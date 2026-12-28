"""
famdash -> Samsung Frame TV (Art Mode)

Fetches the famdash picture (/tv.jpg) and shows it in the Frame's Art Mode, then deletes the
picture it showed last time so the TV's storage doesn't fill up. Run it every 15 to 30 minutes
(Windows Task Scheduler, or cron / a systemd timer on a Raspberry Pi). Settings live in config.ini
next to this file.

  python famdash_frame.py --pair     first time only: press Allow on the TV
  python famdash_frame.py            one update (what the schedule runs)
  python famdash_frame.py --force    update even if the TV isn't in Art Mode right now
  python famdash_frame.py --every 15 keep running, one update every 15 minutes
  python famdash_frame.py --cleanup  delete every famdash picture this script put on the TV

Uses the open-source samsungframetv library (Samsung's unofficial local art API). Works only from a
computer on the same home network as the TV.
"""
import argparse
import configparser
import hashlib
import json
import logging
import os
import socket
import sys
import time
from logging.handlers import RotatingFileHandler
from pathlib import Path

HERE = Path(__file__).resolve().parent
MY_PHOTOS = "MY-C0002"  # the TV's "My Photos" category, where uploads go

log = logging.getLogger("famdash_frame")


def setup_logging(log_path):
    log.setLevel(logging.INFO)
    fmt = logging.Formatter("%(asctime)s %(levelname)s %(message)s", "%Y-%m-%d %H:%M:%S")
    fh = RotatingFileHandler(log_path, maxBytes=300_000, backupCount=1, encoding="utf-8")
    fh.setFormatter(fmt)
    log.addHandler(fh)
    if sys.stdout and sys.stdout.isatty():
        sh = logging.StreamHandler(sys.stdout)
        sh.setFormatter(fmt)
        log.addHandler(sh)
    # the library is chatty at INFO; keep its warnings
    logging.getLogger("samsungframetv").setLevel(logging.WARNING)
    logging.getLogger("samsungframetv").addHandler(fh)


def load_config(path):
    cp = configparser.ConfigParser(inline_comment_prefixes=(";", "#"))
    if not cp.read(path, encoding="utf-8"):
        sys.exit(f"Can't find {path}. Copy config.example.ini to config.ini and fill it in.")
    c = {
        "tv_ip": cp.get("tv", "ip", fallback="").strip(),
        "url": cp.get("famdash", "url", fallback="").strip(),
        "key": cp.get("famdash", "key", fallback="").strip(),
        "view": cp.get("famdash", "view", fallback="dashboard").strip().lower(),
        "person": cp.get("famdash", "person", fallback="").strip(),
        "max_age": cp.getint("famdash", "max_age_minutes", fallback=10) * 60,
        "matte": cp.get("art", "matte", fallback="none").strip() or "none",
        "take_over": cp.getboolean("art", "take_over", fallback=True),
    }
    missing = [k for k in ("tv_ip", "url", "key") if not c[k] or c[k].startswith("PASTE")]
    if missing:
        sys.exit(f"config.ini still needs: {', '.join(missing)}")
    return c


def load_state(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return {"uploads": [], "last_hash": ""}


def save_state(path, state):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def tv_reachable(ip, port=8002, timeout=3.0):
    try:
        with socket.create_connection((ip, port), timeout=timeout):
            return True
    except OSError:
        return False


def connect(c, timeout=10):
    from samsungframetv import SamsungTVWS
    return SamsungTVWS(host=c["tv_ip"], port=8002, token_file=str(HERE / "tv-token.txt"),
                       timeout=timeout, name="famdash")


def fetch_picture(c):
    import requests
    params = {"maxAge": str(c["max_age"])}
    if c["view"] == "photo":
        params["photos"] = "1"
    elif c["person"]:
        params["p"] = c["person"]
    # the key goes in a header, not the address, so it stays out of logs
    r = requests.get(c["url"], params=params, headers={"x-famdash-key": c["key"]}, timeout=90)
    if r.status_code == 401:
        raise RuntimeError("famdash said the family key is wrong (check key in config.ini)")
    if r.status_code != 200 or not r.headers.get("content-type", "").startswith("image/"):
        raise RuntimeError(f"famdash didn't send a picture (HTTP {r.status_code}): {r.text[:200]}")
    return r.content


def my_photo_ids(art):
    return {item["content_id"] for item in art.available(MY_PHOTOS) if "content_id" in item}


def pair(c):
    if not tv_reachable(c["tv_ip"]):
        sys.exit(f"Can't reach the TV at {c['tv_ip']}. Is it on, and is the address right?")
    tv = connect(c, timeout=30)
    print("Look at the TV now and press Allow (you have about a minute)...")
    tv.pair(timeout=60)
    art = tv.art(timeout=10)
    if not art.supported():
        sys.exit("Paired, but this TV says it doesn't support Art Mode.")
    print(f"Paired. Art Mode is {art.get_artmode()}. Pictures famdash can manage: {len(my_photo_ids(art))} in My Photos.")


def update(c, state, state_path, force=False):
    if not tv_reachable(c["tv_ip"]):
        log.info("TV is off or not on the network; nothing to do")
        return
    art = connect(c).art(timeout=15)
    mode = art.get_artmode()
    if mode != "on" and not force:
        log.info("TV isn't in Art Mode (%s); skipping", mode)
        return
    if not c["take_over"] and state["uploads"]:
        current = (art.get_current() or {}).get("content_id")
        if current not in state["uploads"]:
            log.info("Someone picked other art (%s); leaving it (take_over = no)", current)
            return

    data = fetch_picture(c)
    digest = hashlib.sha256(data).hexdigest()
    before = my_photo_ids(art)
    if digest == state.get("last_hash") and state["uploads"] and state["uploads"][-1] in before:
        log.info("Picture unchanged; nothing to upload")
        return

    new_id = art.upload(data, file_type="JPEG", matte=c["matte"], portrait_matte=c["matte"])
    if not new_id:  # some TVs don't confirm in time; find it by looking at what's new
        time.sleep(3)
        added = my_photo_ids(art) - before
        new_id = added.pop() if len(added) == 1 else None
    if not new_id:
        raise RuntimeError("The TV took the picture but didn't say which one it was; will try again next run")
    state["uploads"].append(new_id)
    save_state(state_path, state)  # record it first, so it can always be cleaned up later

    art.select_image(new_id, show=(mode == "on"))
    log.info("Showing %s (%d KB)", new_id, len(data) // 1024)

    old = [cid for cid in state["uploads"] if cid != new_id]
    if old:
        still_there = [cid for cid in old if cid in before]
        if still_there:
            try:
                art.delete_list(still_there)
                log.info("Deleted old famdash picture(s): %s", ", ".join(still_there))
            except Exception as e:  # keep them listed and try again next run
                log.warning("Couldn't delete %s yet: %s", still_there, e)
                state["uploads"] = still_there + [new_id]
                state["last_hash"] = digest
                save_state(state_path, state)
                return
    state["uploads"] = [new_id]
    state["last_hash"] = digest
    save_state(state_path, state)


def cleanup(c, state, state_path):
    art = connect(c).art(timeout=15)
    there = my_photo_ids(art)
    ids = [cid for cid in state["uploads"] if cid in there]
    if ids:
        art.delete_list(ids)
    print(f"Deleted {len(ids)} famdash picture(s) from the TV.")
    state["uploads"], state["last_hash"] = [], ""
    save_state(state_path, state)


def main():
    ap = argparse.ArgumentParser(description="Show famdash in a Samsung Frame TV's Art Mode")
    ap.add_argument("--config", default=str(HERE / "config.ini"))
    ap.add_argument("--pair", action="store_true", help="first-time pairing (press Allow on the TV)")
    ap.add_argument("--force", action="store_true", help="update even if the TV isn't in Art Mode")
    ap.add_argument("--every", type=float, metavar="MINUTES", help="keep running, updating this often")
    ap.add_argument("--cleanup", action="store_true", help="delete every famdash picture from the TV")
    args = ap.parse_args()

    setup_logging(HERE / "famdash_frame.log")
    c = load_config(args.config)
    state_path = HERE / "state.json"
    state = load_state(state_path)

    if args.pair:
        return pair(c)
    if args.cleanup:
        return cleanup(c, state, state_path)
    while True:
        try:
            update(c, state, state_path, force=args.force)
        except Exception as e:
            log.error("Update failed: %s", e)
            if not args.every:
                sys.exit(1)
        if not args.every:
            return
        time.sleep(max(1.0, args.every) * 60)


if __name__ == "__main__":
    main()
