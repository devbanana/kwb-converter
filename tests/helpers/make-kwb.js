// Build a synthetic .kwb file in memory, laid out like the real samples:
//   0x000-0x1FF  title as UTF-16LE braille ASCII, NUL-padded
//   0x200-0x257  settings block
//   0x258-0x26D  fixed 22-byte block
//   0x26E-       body bytes (pass the 0x1A terminator yourself if wanted)
//
// All content used with this helper must be invented. Never real sample text.

export const BODY_START = 0x26e;

export function makeKwb(title, body) {
  const out = new Uint8Array(BODY_START + body.length);

  for (let i = 0; i < title.length; i++) {
    out[i * 2] = title.charCodeAt(i);
    out[i * 2 + 1] = 0;
  }

  const settings = [0x1a, 0x00, 0x60, 0x06, 0x0c, 0x00, 0x00, 0x00, 0x00, 0x00,
    ...Array(10).fill(0x03), ...Array(10).fill(0x54), 0xb0, 0x0d];
  out.set(settings, 0x200);

  out.set([0x02, 0xd8, 0x04, 0x09, 0x84, 0x09, 0x04, 0x02, 0x00, 0x00, 0x00,
    0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x04, 0xd8, 0x02], 0x258);

  for (let i = 0; i < body.length; i++) out[BODY_START + i] = body.charCodeAt(i);
  return out;
}
