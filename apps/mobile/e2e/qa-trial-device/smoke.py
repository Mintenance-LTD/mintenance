"""Drive the offline subscription APK on a disposable Android 14 emulator."""
import os
from pathlib import Path
import re
import subprocess
import time
import xml.etree.ElementTree as ET

EXPECTED = {
    "GITHUB_ACTIONS": "true",
    "RUNNER_ENVIRONMENT": "github-hosted",
    "RUNNER_OS": "Linux",
    "GITHUB_EVENT_NAME": "workflow_dispatch",
    "GITHUB_REPOSITORY": "Mintenance-LTD/mintenance",
    "GITHUB_REF": "refs/heads/qa/trial-20270101",
    "MINTENANCE_TRIAL_DEVICE_QA": "1",
}
if any(os.environ.get(key) != value for key, value in EXPECTED.items()):
    raise SystemExit("Only the opt-in Android trial job may run this fixture.")

PACKAGE = "com.mintenance.qa.trialdevice"
APK = Path("trial-device-qa/android/app/build/outputs/apk/release/app-release.apk")


def adb(*args):
    return subprocess.check_output(
        ["adb", "-e", *args], timeout=90, text=True, stderr=subprocess.STDOUT
    ).strip()


def tree():
    try:
        adb("shell", "uiautomator", "dump", "/sdcard/trial-qa.xml")
        xml = adb("exec-out", "cat", "/sdcard/trial-qa.xml")
        return list(ET.fromstring(xml).iter("node"))
    except (subprocess.CalledProcessError, ET.ParseError):
        return []  # Transient while switching activities. The caller has a deadline.


def text(node):
    return " ".join(
        (node.get("text") or node.get("content-desc") or "").split()
    ).casefold()


def bounds(node):
    return list(map(int, re.findall(r"-?\d+", node.get("bounds", ""))))


def visible(nodes, label, exact=False):
    for node in nodes:
        if node.get("package") != PACKAGE:
            continue
        if not (text(node) == label.casefold() if exact else label.casefold() in text(node)):
            continue
        box = bounds(node)
        if len(box) == 4 and box[2] > box[0] and box[3] > box[1]:
            return node
    return None


def wait(label, *, exact=False, scroll=False):
    deadline = time.monotonic() + 55
    swipes = 0
    while time.monotonic() < deadline:
        nodes = tree()
        node = visible(nodes, label, exact)
        if node is not None:
            return node
        if visible(nodes, "Unexpected offline trial step") is not None:
            raise SystemExit("Offline service rejected the sequence before " + label)
        if scroll and swipes < 6 and visible(nodes, "Offline trial test") is not None:
            swipe(0.78, 0.46)
            swipes += 1
        time.sleep(0.3)
    raise SystemExit("Missing expected Android control: " + label)


def swipe(start, end):
    adb("shell", "input", "swipe", str(width // 2), str(int(height * start)),
        str(width // 2), str(int(height * end)), "380")
    time.sleep(0.6)


def tap(label, *, scroll=False):
    node = wait(label, exact=True, scroll=scroll)
    left, top, right, bottom = bounds(node)
    adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))


def absent(*labels):
    nodes = tree()
    if not any(n.get("package") == PACKAGE for n in nodes):
        raise SystemExit("The fixture left the foreground unexpectedly")
    for label in labels:
        if visible(nodes, label) is not None:
            raise SystemExit("Unexpected Android control: " + label)


def review(plan, price):
    wait("Available Plans")
    tap("Review offer", scroll=True)
    wait("Review " + plan)
    wait("£0 for 30 days")
    wait(price + " per month automatically")
    tap("Continue")
    # Don't interact with any settings. Leave this activity using Back only.
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        if any(n.get("package") == "com.android.settings" for n in tree()):
            adb("shell", "input", "keyevent", "KEYCODE_BACK")
            return
        time.sleep(0.4)
    raise SystemExit("The checkout stand-in did not open an Android activity")


adb("wait-for-device")
if adb("shell", "getprop", "ro.kernel.qemu") != "1":
    raise SystemExit("This fixture must run on an emulator")
if not APK.is_file() or adb("shell", "pm", "list", "packages", PACKAGE):
    raise SystemExit("Expected a fresh emulator and the disposable fixture APK")
width, height = map(int, re.findall(r"(\d+)x(\d+)", adb("shell", "wm", "size"))[-1])
if "Success" not in adb("install", str(APK)):
    raise SystemExit("Could not install offline trial fixture")
try:
    adb("shell", "am", "start", "-W", "-n", PACKAGE + "/.MainActivity")
    wait("Offline trial test")
    tap("Landlord")
    review("Landlord", "£24.99")
    wait("Trial confirmed")
    wait("cancel before")
    tap("OK")
    wait("Resume verified")
    swipe(0.28, 0.93)
    wait("30 days remaining in trial")
    wait("First charge on")
    print("PASS Landlord review, Android resume and confirmed trial", flush=True)

    tap("Cancel Subscription")
    wait("Keep Subscription")
    tap("Cancel")
    wait("Cancelled", exact=True)
    tap("OK")
    wait("Ends on")
    absent("Cancel Subscription", "First charge on")
    print("PASS cancellation keeps access and removes renewal", flush=True)

    tap("Abandon")
    review("Professional", "£29.00")
    wait("Checkout still open")
    swipe(0.28, 0.93)
    wait("No Plan")
    absent("Trial confirmed", "days remaining in trial", "Cancel Subscription")
    print("PASS unfinished checkout grants no trial", flush=True)

    tap("Founder")
    wait("Your early-user benefits are active")
    wait("Business features without a monthly subscription charge")
    absent("Available Plans", "Review offer", "days remaining in trial")
    print("PASS founder benefits with no checkout or countdown", flush=True)
finally:
    adb("uninstall", PACKAGE)
