# famdash on the Samsung Frame (Art Mode)

A small Python script that puts the famdash dashboard in the Frame TV's Art Mode and refreshes it.
It runs on any always-on computer on the same home network as the TV: a Windows PC now, a Raspberry Pi later.

How it works: every run, it checks that the TV is on and in Art Mode, downloads a 4K picture of
the dashboard from famdash (`/tv.jpg`), uploads it to the TV's **My Photos**, shows it, and deletes the
famdash picture from the run before. It only ever deletes pictures it uploaded itself.
When the TV is off or showing regular TV, it does nothing.

Tested against a stand-in TV only. Built on the open-source
[samsungframetv](https://github.com/NickWaterton/samsung-tv-ws-api) library, which supports 2021 to 2024 Frames
(LS03D is a 2024 model). It uses Samsung's unofficial local API, so a TV firmware update could break it until the library catches up.

## Windows setup (about 15 minutes)

Use PowerShell (Start menu, type PowerShell).

1. **Install Python** (skip if `py --version` already shows 3.10 or newer):
   ```
   winget install -e --id Python.Python.3.12
   ```
   Then close PowerShell and open a new one.

2. **Get the files** into `C:\famdash-frame`:
   ```
   mkdir C:\famdash-frame; cd C:\famdash-frame
   $base = "https://raw.githubusercontent.com/marcmywords/famdash/main/tools/frame-sender"
   "famdash_frame.py","requirements.txt","config.example.ini" | % { iwr "$base/$_" -OutFile $_ -UseBasicParsing }
   ```

3. **Install what the script needs** (into its own folder, so nothing else on the PC changes):
   ```
   py -3 -m venv venv
   .\venv\Scripts\python -m pip install -r requirements.txt
   ```

4. **Fill in the settings:**
   ```
   copy config.example.ini config.ini
   notepad config.ini
   ```
   Put in the TV's address (on the TV: **Settings > General > Network > Network Status > IP Settings**)
   and your famdash family key, then save.

5. **Pair with the TV.** Turn the TV on, run this, and press **Allow** on the TV:
   ```
   .\venv\Scripts\python famdash_frame.py --pair
   ```
   Tip: on the TV, **Settings > General > External Device Manager > Device Connection Manager >
   Access Notification > First Time Only** stops it asking again.

6. **Try it.** Put the TV in Art Mode (short press of the power button on the remote), then:
   ```
   .\venv\Scripts\python famdash_frame.py --force
   ```
   The dashboard should appear on the TV within a minute. If not, `famdash_frame.log` in the folder says why.

7. **Run it every 15 minutes, even at the sign-in screen.** Open PowerShell **as administrator**
   (right-click PowerShell > Run as administrator) and paste:
   ```
   schtasks /create /tn "famdash Frame" /tr "C:\famdash-frame\venv\Scripts\python.exe C:\famdash-frame\famdash_frame.py" /sc minute /mo 15 /ru SYSTEM /f
   ```
   It runs as the system account, so it keeps working when nobody is signed in and after restarts.

8. **Keep the PC from going to sleep** (the screen can still turn off). In the same administrator window:
   ```
   powercfg /change standby-timeout-ac 0
   powercfg /change hibernate-timeout-ac 0
   ```

To stop it: `schtasks /delete /tn "famdash Frame" /f`. To remove every famdash picture from the TV:
`.\venv\Scripts\python famdash_frame.py --cleanup`.

## Settings (config.ini)
- `view = dashboard` shows the Family calendar; `view = photo` shows a photo from your shared album with the week along the bottom.
- `person =` a person's id (from famdash Settings) or `everyone` shows that view instead of Family.
- `take_over = no` leaves other art alone if someone picks it on the TV; `yes` brings famdash back every run.
- `matte = none` fills the screen; any matte name the TV offers also works.
- If an Art Mode slideshow is turned on, it will swap famdash out. Turn the slideshow off on the TV.
- A fixed address for the TV in your router's settings (a "DHCP reservation") keeps the IP from changing.

## Raspberry Pi (later)
Same steps with Linux commands: copy the folder to `~/famdash-frame`, then
```
python3 -m venv venv && venv/bin/pip install -r requirements.txt
cp config.example.ini config.ini && nano config.ini
venv/bin/python famdash_frame.py --pair
```
and add a line with `crontab -e`:
```
*/15 * * * * $HOME/famdash-frame/venv/bin/python $HOME/famdash-frame/famdash_frame.py
```
Copy `tv-token.txt` from the PC to skip pairing again.

## Notes
- The picture is made by Cloudflare Browser Rendering, the same as the e-ink frame's `/frame.png`. Renders only happen while the TV is in Art Mode, and famdash caches each one for 10 minutes.
- `config.ini`, `tv-token.txt`, `state.json` and the log stay on your computer and are ignored by git.
