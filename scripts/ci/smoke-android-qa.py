"""Smoke test an isolated, newly installed staging APK. No account required."""
import os
import re
import subprocess
import time
import sys
import xml.etree.ElementTree as ET

DETOX = sys.argv[1:] == ["--detox"]
if sys.argv[1:] and not DETOX:
    raise SystemExit("Unknown smoke target")
if DETOX and not (
    os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"
    and os.environ.get("MINTENANCE_AGENCY_DEVICE_QA") == "1"
    and os.environ.get("EXPO_PUBLIC_ENVIRONMENT") == "staging"
    and os.environ.get("EXPO_PUBLIC_SUPABASE_URL", "").rstrip("/")
    == "https://pzothyoipifjwnypzcuv.supabase.co"
):
    raise SystemExit("Detox preflight requires isolated hosted staging")

PACKAGE = "com.mintenance.app" if DETOX else "com.mintenance.app.staging"
APK = ("apps/mobile/android/app/build/outputs/apk/release/app-release.apk"
       if DETOX else os.path.join(os.environ["RUNNER_TEMP"], "qa.apk"))


def adb(*args):
    return subprocess.check_output(["adb", "-e", *args], timeout=90, text=True).strip()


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
    system_title = next((name for name in ("System UI", "Process system", "Pixel Launcher",
                         "Google Play services", "Launcher3") if title.startswith(name + " ")), None)
    print("Android unresponsive process", system_title or package, flush=True)
    if "mintenance" in title.lower() or PACKAGE in anr:
        raise SystemExit("Mintenance stopped responding")
    if package not in {"com.android.systemui", "com.google.android.apps.nexuslauncher",
                       "system", "system_server", "com.android.launcher3", "com.google.android.gms"} and not system_title:
        raise SystemExit("Unidentified Android application stopped responding")
    tap(wait)
    return True


def find_input(nodes, control):
    return next((n for n in nodes if n.get("package") == PACKAGE
                 and n.get("class") == "android.widget.EditText"
                 and n.get("resource-id").split("/")[-1] == control), None)


def check_focus(nodes, control):
    for _ in range(4):
        if not handle_system_dialog(nodes):
            field = find_input(nodes, control)
            if field is not None:
                tap(field)
                time.sleep(1)
                refreshed = tree()
                if not handle_system_dialog(refreshed):
                    active = find_input(refreshed, control)
                    if active is None or active.get("focused") != "true":
                        raise SystemExit(control + " did not retain focus")
                    print(control, "retained focus", flush=True)
                    # Dismiss an open keyboard without navigating back on devices
                    # configured with a hardware keyboard.
                    if "mInputShown=true" in adb("shell", "dumpsys", "input_method"):
                        adb("shell", "input", "keyevent", "KEYCODE_BACK")
                    return
        time.sleep(1)
        nodes = tree()
    raise SystemExit("Could not inspect " + control + " through system dialogs")


adb("shell", "input", "keyevent", "KEYCODE_HOME")
if "package:" + PACKAGE in adb("shell", "pm", "list", "packages", PACKAGE).splitlines():
    raise SystemExit("Expected a clean emulator")
if "Success" not in adb("install", APK):
    raise SystemExit("Could not install staging APK")
for _ in range(4):
    time.sleep(4)
    if not handle_system_dialog(tree()):
        break
print("Launching staging APK", PACKAGE, flush=True)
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
        check_focus(nodes, "email-input")
        check_focus(tree(), "password-input")
        print("Staging app opened, both sign-in fields accepted focus", flush=True)
        if DETOX:
            adb("shell", "am", "force-stop", PACKAGE)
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
