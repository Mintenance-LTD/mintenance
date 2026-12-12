"""Smoke test an isolated, newly installed staging APK. No account required."""
import os
import re
import subprocess
import time
import xml.etree.ElementTree as ET

PACKAGE = "com.mintenance.app.staging"


def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=90, text=True).strip()


def tree():
    adb("shell", "uiautomator", "dump", "/sdcard/window.xml")
    return list(ET.fromstring(adb("exec-out", "cat", "/sdcard/window.xml")).iter("node"))


def tap(node):
    x, y, right, bottom = map(int, re.findall(r"\d+", node.get("bounds")))
    adb("shell", "input", "tap", str((x + right) // 2), str((y + bottom) // 2))


def handle_system_dialog(nodes):
    wait = next((n for n in nodes if n.get("resource-id").endswith(":id/aerr_wait")), None)
    if wait is None:
        return False
    title = next((n.get("text", "") for n in nodes if n.get("resource-id").endswith(":id/alertTitle")), "")
    anr = adb("shell", "dumpsys", "activity", "lastanr")
    process = re.search(r"ANR in ([\w.]+)", anr)
    package = process.group(1) if process else "unknown"
    print("Android unresponsive process", package, flush=True)
    if "mintenance" in title.lower() or PACKAGE in anr:
        raise SystemExit("Mintenance stopped responding")
    if package not in {"com.android.systemui", "com.google.android.apps.nexuslauncher",
                       "system", "system_server", "com.android.launcher3", "com.google.android.gms"} and not (
            title.startswith(("System UI ", "Process system ", "Pixel Launcher ", "Google Play services "))):
        raise SystemExit("Unidentified Android application stopped responding")
    tap(wait)
    return True


adb("shell", "input", "keyevent", "KEYCODE_HOME")
adb("install", os.path.join(os.environ["RUNNER_TEMP"], "qa.apk"))
for _ in range(4):
    time.sleep(4)
    if not handle_system_dialog(tree()):
        break
print("Launching signed staging APK", flush=True)
launch = adb("shell", "am", "start", "-W", "-n", PACKAGE + "/.MainActivity")
if "Status: ok" not in launch:
    raise SystemExit("Android could not launch the staging activity")
deadline = time.monotonic() + 100
previous = None
while time.monotonic() < deadline:
    time.sleep(2)
    nodes = tree()
    if handle_system_dialog(nodes):
        continue
    ids = {node.get("resource-id").split("/")[-1] for node in nodes}
    labels = {"Sign in to an existing account", "Skip onboarding"}
    actions = {n.get("content-desc") for n in nodes if n.get("content-desc") in labels}
    packages = {n.get("package") for n in nodes}
    if (ids, actions, packages) != previous:
        print("Visible controls", sorted(ids - {""}), sorted(actions), sorted(packages), flush=True)
        previous = (ids, actions, packages)
    inputs = [node for node in nodes if node.get("package") == PACKAGE
              and node.get("class") == "android.widget.EditText"]
    if len(inputs) >= 2 and "login-submit" in ids:
        for index in range(2):
            field = [n for n in tree() if n.get("package") == PACKAGE
                     and n.get("class") == "android.widget.EditText"][index]
            tap(field)
            time.sleep(1)
            # Opening the keyboard can move the field without losing focus.
            refreshed = [n for n in tree() if n.get("package") == PACKAGE
                         and n.get("class") == "android.widget.EditText"]
            if len(refreshed) <= index or refreshed[index].get("focused") != "true":
                raise SystemExit("Field did not retain focus")
            adb("shell", "input", "keyevent", "KEYCODE_BACK")
            time.sleep(1)
        print("Staging app opened, both sign-in fields accepted focus")
        break
    for node in nodes:
        if node.get("package") == PACKAGE and not inputs and (
                node.get("content-desc") in labels or
                node.get("text").lower() in {"sign in", "log in", "skip"}):
            tap(node)
            break
        if node.get("resource-id").endswith("permission_deny_button"):
            tap(node)
            break
else:
    raise SystemExit("Login form was not ready within 100 seconds")
