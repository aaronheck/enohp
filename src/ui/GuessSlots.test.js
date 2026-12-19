import React from 'react';
import { render, fireEvent } from '@testing-library/react';
import GuessSlots, { guessFromSlots, slotsComplete } from './GuessSlots';

test('typed words are lowercased for sending, without rewriting the box', () => {
  expect(guessFromSlots(2, {}, 'Hot Dog')).toBe('hot dog');
  expect(guessFromSlots(3, { 1: 'the' }, 'Walk dog')).toBe('walk the dog');
  expect(slotsComplete(2, {}, 'Hot ')).toBe(false);
});

function typing(value, inputType, data, next) {
  const onChange = jest.fn();
  const { container } = render(<GuessSlots count={2} value={value} onChange={onChange} />);
  const el = container.querySelector('input');
  const ev = new Event('beforeinput', { bubbles: true });
  Object.assign(ev, { inputType, data });
  el.dispatchEvent(ev);
  fireEvent.change(el, { target: { value: next } });
  return onChange.mock.calls[0][0];
}

test('a real space key moves to the next blank', () => {
  expect(typing('hel', 'insertText', ' ', 'hel ')).toBe('hel ');
});

test('a space iOS adds by itself does not jump to the next word', () => {
  expect(typing('hel', 'insertReplacementText', 'hello ', 'hello ')).toBe('hello');
  expect(typing('Hel', 'insertText', 'lo ', 'Hello ')).toBe('Hello');
});
