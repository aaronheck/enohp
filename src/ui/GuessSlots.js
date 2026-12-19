import React, { useEffect, useRef, useState } from 'react';
import './GuessSlots.css';

/**
 * Type your guess straight into the word blanks. There's one real (invisible) text box
 * stretched over the blanks, so the phone keyboard behaves normally; what you type is
 * drawn into the empty slots. Space moves to the next blank. Locked words (ones a past
 * guess got right) are already filled in and can't be changed: you type around them.
 *
 * value: what the player typed, i.e. the words for the unlocked slots, space-separated.
 * Use guessFromSlots(count, revealed, value) to get the full guess to send.
 */
export default function GuessSlots({ count, revealed = {}, fresh = [], value, onChange, onFocus, disabled, inputId, label }) {
  const input = useRef(null);
  const [focused, setFocused] = useState(false);
  const open = openSlots(count, revealed);
  const typed = splitTyped(value);
  // Which open slot the cursor is in: the last typed word, or the next one after a space.
  const active = Math.min(open.length - 1, value.endsWith(' ') || !value ? typed.length : typed.length - 1);

  // Only a real press of the space key moves to the next blank. iOS sometimes adds a space
  // by itself (predictive text, or as the keyboard finishes loading), which used to jump the
  // cursor to the next word mid-word.
  const lastInput = useRef(null);
  useEffect(() => {
    const el = input.current;
    if (!el) return undefined;
    const note = (e) => (lastInput.current = { type: e.inputType, data: e.data });
    el.addEventListener('beforeinput', note);
    return () => el.removeEventListener('beforeinput', note);
  }, []);

  const change = (e) => {
    let v = e.target.value.replace(/\s+/g, ' ').replace(/^ /, '');
    const li = lastInput.current;
    lastInput.current = null;
    const typedSpace = li && li.type === 'insertText' && li.data === ' ';
    if (v.endsWith(' ') && !value.endsWith(' ') && v.length > value.length && li && !typedSpace) v = v.trimEnd();
    // No more words than there are open blanks; a space after the last blank does nothing.
    const parts = v.split(' ');
    if (parts.length > open.length) v = parts.slice(0, open.length).join(' ');
    // Pass it on as typed: rewriting the box (e.g. lowercasing) makes iOS treat it as a
    // replacement and misbehave. Words are lowercased for display and sending instead.
    onChange(v);
  };

  let k = 0;
  return (
    <div className={'slots' + (focused ? ' focused' : '') + (disabled ? ' disabled' : '')} onClick={() => !disabled && input.current && input.current.focus()}>
      <div className="slots-row" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => {
          if (revealed[i]) {
            return (
              <span key={i} className={'slot locked' + (fresh.includes(i) ? ' pop' : '')}>
                {revealed[i]}
              </span>
            );
          }
          const idx = k++;
          const word = typed[idx] || '';
          const isActive = focused && idx === active;
          return (
            <span key={i} className={'slot' + (word ? ' filled' : '') + (isActive ? ' active' : '')}>
              {word}
              {isActive && <i className="caret" />}
            </span>
          );
        })}
      </div>
      <input
        ref={input}
        id={inputId}
        className="slots-input"
        value={value}
        onChange={change}
        onFocus={() => {
          setFocused(true);
          if (onFocus) onFocus();
        }}
        onBlur={() => setFocused(false)}
        // Keep the cursor at the end: editing is by typing and backspace.
        onSelect={(e) => {
          const end = e.target.value.length;
          if (e.target.selectionStart !== end) e.target.setSelectionRange(end, end);
        }}
        aria-label={label || 'Your guess'}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="go"
        maxLength={80}
        disabled={disabled}
      />
    </div>
  );
}

/** Indexes of the blanks still to be filled. */
export function openSlots(count, revealed = {}) {
  return Array.from({ length: count }, (_, i) => i).filter((i) => !revealed[i]);
}

function splitTyped(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .split(' ')
    .filter(Boolean);
}

/** Every blank filled? */
export function slotsComplete(count, revealed, value) {
  return splitTyped(value).length >= openSlots(count, revealed).length;
}

/** The whole guess: locked words in place, typed words in the open blanks. */
export function guessFromSlots(count, revealed = {}, value) {
  const typed = splitTyped(value);
  let k = 0;
  return Array.from({ length: count }, (_, i) => (revealed[i] ? revealed[i] : typed[k++] || ''))
    .filter(Boolean)
    .join(' ');
}
