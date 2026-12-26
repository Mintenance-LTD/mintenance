// Xcode can print secure input, UI trees and paths to attachments. Emit only
// fixed probe milestones, source line numbers and broad failure categories.
const markers = new Set([
  'launching app', 'welcome visible', 'login visible', 'registration visible',
  'software keyboard visible', 'first rules met 1', 'letter keys tapped',
  'letters rules met 3', 'number rules met 4', 'number and symbol tapped',
  'software keyboard met all five rules',
]);

function classify(line) {
  if (line.startsWith('Mint QA ') && markers.has(line.slice(8))) return line;
  const swift = /RegistrationKeyboard\.swift:(\d{1,5})(?::\d+)?: error:/.exec(line);
  if (swift) return 'Keyboard probe failed at Swift line ' + swift[1];
  if (/timed out|timeout waiting|exceeded.*time allowance/i.test(line))
    return 'Keyboard probe timeout';
  if (/failed to launch|failed to bootstrap|failed to start|test runner exited/i.test(line))
    return 'Keyboard probe runner startup failed';
  if (/simulator.*(?:failed|unavailable)|unable to find a destination/i.test(line))
    return 'Keyboard probe simulator unavailable';
  if (/failed to get matching snapshot|failed to get matching element/i.test(line))
    return 'Keyboard probe UI element changed';
  if (/\*\* TEST FAILED \*\*|testing failed:|xcodebuild: error:/i.test(line))
    return 'Keyboard probe Xcode test failed';
  return null;
}

if (require.main === module) {
  const lines = require('node:readline').createInterface({ input: process.stdin });
  const seen = new Set();
  lines.on('line', (line) => {
    const message = classify(line);
    if (message && !seen.has(message)) {
      seen.add(message);
      console.log(message);
    }
  });
}
module.exports = { classify };
