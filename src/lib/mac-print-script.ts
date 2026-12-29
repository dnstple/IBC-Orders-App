/**
 * The program that turns the shop Mac into the printer for every device, and
 * the installer that puts it there. Plain bash plus tools every Mac already
 * has (curl, lp, launchd), so it needs no browser and works on old Macs.
 *
 * Keep the bash free of backticks and of a dollar sign followed by a curly
 * brace: both mean something to the template strings here. Mac bash is 3.2.
 */

const AGENT = String.raw`#!/bin/bash
# Italian Bear Chocolate: prints order slips sent from the orders app.
# Installed by the orders app (Settings > Shop printer). Runs in the background.
export LC_ALL=C
umask 077
DIR="$HOME/Library/Application Support/IBC Print"
. "$DIR/config"
LOG="$DIR/log.txt"
PDF="$DIR/job.pdf"

say() { echo "$(date '+%Y-%m-%d %H:%M:%S') $1" >> "$LOG"; }

# Calls a database function. The request goes in on stdin so the key never
# shows in the Mac's process list. Prints the reply, then the HTTP code.
rpc() {
  curl -sS --max-time 30 -X POST "$URL/rest/v1/rpc/$1" -H "apikey: $ANON" \
    -H "Content-Type: application/json" --data-binary @- -w '\n%{http_code}' 2>> "$LOG"
}

finish() { # job id, status, message
  local try code
  for try in 1 2 3 4 5; do
    code=$(printf '{"p_key":"%s","p_job":"%s","p_status":"%s","p_error":"%s"}' "$KEY" "$1" "$2" "$3" | rpc print_station_finish | tail -n 1)
    case "$code" in 2*) return 0 ;; esac
    sleep 3
  done
  say "couldn't report job $1 as $2"
}

decode() { if echo aGk= | base64 -D > /dev/null 2>&1; then base64 -D; else base64 -d; fi; }

print_job() { # job id, base64
  local out req waited
  say "printing $1"
  echo "$2" | fold -w 76 | decode > "$PDF" 2>> "$LOG"
  if [ "$(head -c 4 "$PDF")" != "%PDF" ]; then
    finish "$1" failed "The slip didn't reach the Mac properly. Try again."
    return
  fi
  if ! out=$(lp -d "$PRINTER" -t "Order slip" -o media="$MEDIA" -o fit-to-page "$PDF" 2>&1); then
    say "lp: $out"
    finish "$1" failed "The Mac couldn't find the label printer. Check it's plugged in and still listed in Printers and Scanners."
    return
  fi
  req=$(echo "$out" | sed -n 's/^request id is \([^ ]*\).*/\1/p')
  waited=0
  while [ -n "$req" ] && lpstat -o "$PRINTER" 2> /dev/null | grep -q "^$req "; do
    if [ "$waited" -ge 60 ]; then
      # Cancel it, or it would come out later as well as the retry.
      cancel "$req" 2>> "$LOG"
      say "printer didn't respond, cancelled $req"
      finish "$1" stuck "The printer didn't respond, so this was cancelled. Check it's switched on and has labels, then try again."
      return
    fi
    sleep 2
    waited=$((waited + 2))
  done
  say "printed $1"
  finish "$1" printed ""
}

say "started, printer $PRINTER, paper $MEDIA"
LAST=""
while true; do
  # Keep the log small.
  if [ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 500000 ]; then tail -n 500 "$LOG" > "$LOG.new" && mv "$LOG.new" "$LOG"; fi

  REPLY_ALL=$(printf '{"p_key":"%s","p_printer":"%s"}' "$KEY" "$PRINTER" | rpc print_station_claim)
  CODE=$(echo "$REPLY_ALL" | tail -n 1)
  BODY=$(echo "$REPLY_ALL" | sed '$d' | tr -d '"\\\r\n')
  [ "$CODE" != "$LAST" ] && say "database says $CODE"
  LAST="$CODE"

  if [ "$CODE" = "200" ] && [ -n "$BODY" ]; then
    print_job "$(echo "$BODY" | cut -d '|' -f 1)" "$(echo "$BODY" | cut -d '|' -f 2)"
    rm -f "$PDF"
    continue
  fi

  HOUR=$(date +%H)
  if [ "$CODE" = "401" ] || [ "$CODE" = "403" ]; then sleep 300   # switched off in the app
  elif [ "$HOUR" -ge 22 ] || [ "$HOUR" -lt 7 ]; then sleep 60
  else sleep 10
  fi
done
`;

const PLIST = String.raw`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.italianbear.print</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/caffeinate</string><string>-i</string>
    <string>/bin/bash</string><string>@DIR@/print.sh</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
</dict>
</plist>
`;

const INSTALLER = String.raw`#!/bin/bash
# Sets up this Mac to print Italian Bear Chocolate order slips.
# Everything is inside main() so a half-finished download does nothing.
main() {
  export LC_ALL=C
  umask 077
  local KEY="$1" URL="@URL@" ANON="@ANON@"
  local DIR="$HOME/Library/Application Support/IBC Print"
  local PLIST="$HOME/Library/LaunchAgents/com.italianbear.print.plist"
  local PRINTER MEDIA ALL MATCH N CODE SIZES P

  stop() { echo; echo "STOPPED: $1"; exit 1; }

  echo
  echo "Setting up order slip printing on this Mac..."
  [ "$(uname)" = "Darwin" ] || stop "this only works on a Mac."
  [ "$(id -u)" != "0" ] || stop "run this without sudo."
  echo "$KEY" | grep -Eq '^[0-9a-f]{64}$' || stop "the command is incomplete. Copy all of it from Settings in the orders app."

  CODE=$(printf '{"p_key":"%s","p_job":"00000000-0000-0000-0000-000000000000","p_status":"failed"}' "$KEY" |
    curl -sS --max-time 30 -X POST "$URL/rest/v1/rpc/print_station_finish" -H "apikey: $ANON" \
      -H "Content-Type: application/json" --data-binary @- -o /dev/null -w '%{http_code}')
  case "$CODE" in
    2*) echo "  Connected to the orders app." ;;
    401|403) stop "this command has been replaced by a newer one. Copy the latest from Settings." ;;
    *) stop "couldn't reach the orders app (code $CODE). Check the internet connection. A very old macOS can also cause this." ;;
  esac

  ALL=$(lpstat -p 2> /dev/null | awk '/^printer /{print $2}')
  [ -n "$ALL" ] || stop "no printer is set up. Add the Munbyn in Printers and Scanners, then run this again."
  MATCH=$(echo "$ALL" | grep -iE 'munbyn|itpp|130b|label')
  if [ -n "$MATCH" ] && [ "$(echo "$MATCH" | wc -l | tr -d ' ')" = "1" ]; then
    PRINTER="$MATCH"
  else
    echo; echo "Which one is the label printer?"
    echo "$ALL" | awk '{print "  " NR ") " $0}'
    printf "Type its number and press Return: "
    read -r N < /dev/tty
    PRINTER=$(echo "$ALL" | awk -v n="$N" 'NR == n')
    [ -n "$PRINTER" ] || stop "that number isn't in the list."
  fi
  echo "  Printer: $PRINTER"

  # The driver's own name for a 4x6 label, else the nearest it offers.
  SIZES=$(lpoptions -p "$PRINTER" -l 2> /dev/null | grep '^PageSize' | cut -d ':' -f 2 | tr ' ' '\n' | grep .)
  MEDIA=""
  for P in '^w288h432$' '^4x6' '^w28[0-9]h43[0-9]$' '^(100|101|102)x(150|152)' '^w28[0-9]h42[0-9]$' '^100x14[0-9]'; do
    [ -n "$MEDIA" ] || MEDIA=$(echo "$SIZES" | tr -d '*' | grep -iE "$P" | head -n 1)
  done
  [ -n "$MEDIA" ] || MEDIA=$(echo "$SIZES" | grep '^\*' | head -n 1 | tr -d '*')
  [ -n "$MEDIA" ] || MEDIA="Custom.4x6in"
  echo "  Label size: $MEDIA"

  mkdir -p "$DIR" "$HOME/Library/LaunchAgents" || stop "couldn't create the program's folder."
  {
    printf "URL='%s'\n" "$URL"
    printf "ANON='%s'\n" "$ANON"
    printf "KEY='%s'\n" "$KEY"
    printf "PRINTER='%s'\n" "$PRINTER"
    printf "MEDIA='%s'\n" "$MEDIA"
  } > "$DIR/config"
  cat > "$DIR/print.sh" << 'IBC_AGENT_END'
@AGENT@IBC_AGENT_END
  cat > "$PLIST" << 'IBC_PLIST_END'
@PLIST@IBC_PLIST_END
  sed -i.bak "s|@DIR@|$DIR|" "$PLIST" && rm -f "$PLIST.bak"
  chmod 644 "$PLIST"
  cat > "$DIR/uninstall.sh" << 'IBC_UNINSTALL_END'
#!/bin/bash
launchctl unload -w "$HOME/Library/LaunchAgents/com.italianbear.print.plist" 2> /dev/null
rm -f "$HOME/Library/LaunchAgents/com.italianbear.print.plist"
rm -rf "$HOME/Library/Application Support/IBC Print"
echo "Order slip printing has been removed from this Mac."
IBC_UNINSTALL_END

  launchctl unload "$PLIST" 2> /dev/null
  launchctl load -w "$PLIST" || stop "macOS wouldn't start the program."

  echo
  echo "DONE. This Mac now prints order slips by itself."
  echo "Leave it switched on and logged in. You can close this window."
  echo "To check it, go to Settings in the orders app and press Print a test slip."
}
main "$@"
`;

/** Replaces a marker with exact text (a plain string would treat "$'" as special). */
const put = (into: string, marker: string, text: string) => into.replace(marker, () => text);

export function macInstaller(supabaseUrl: string, anonKey: string): string {
  const url = supabaseUrl.replace(/\/$/, '');
  if (!/^https?:\/\/[\w.:-]+$/.test(url) || !/^[\w.-]+$/.test(anonKey)) throw new Error('Unexpected Supabase settings');
  let s = put(INSTALLER, '@URL@', url);
  s = put(s, '@ANON@', anonKey);
  s = put(s, '@AGENT@', AGENT);
  s = put(s, '@PLIST@', PLIST);
  // A Windows checkout gives this file CRLF endings, which bash on the Mac can't run.
  return s.replace(/\r\n?/g, '\n');
}
