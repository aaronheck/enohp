import { aacConfig } from './puzzleVideo';

test('AAC setup bytes (AudioSpecificConfig)', () => {
  expect([...aacConfig(48000, 1)]).toEqual([0x11, 0x88]);
  expect([...aacConfig(44100, 2)]).toEqual([0x12, 0x10]);
  expect([...aacConfig(48000, 2)]).toEqual([0x11, 0x90]);
});
