// The answer the lead gives at the end of its turn is read once more before it goes out. Where it hands a step back to the
// human, a warning quotes the sentence; nothing is refused here.
import { hands, warning } from '../../human/hands.mjs';

export function check(e) {
  if (!e.main) return null;
  const text = warning(hands(e.last_assistant_message));
  return text ? { system: text } : null;
}
