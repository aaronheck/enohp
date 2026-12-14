import React from 'react';
import './WordBlanks.css';

/**
 * One blank per word of the answer. Words a guess got right lock into their slot.
 * All blanks are the same width, so they don't give away word lengths.
 * revealed: { [index]: word }; fresh: indexes revealed by the latest guess (they pop in).
 */
export default function WordBlanks({ count, revealed = {}, fresh = [] }) {
  if (!count) return null;
  const found = Object.keys(revealed).length;
  return (
    <div className="blanks" aria-label={`${count} ${count === 1 ? 'word' : 'words'}, ${found} found`}>
      {Array.from({ length: count }, (_, i) =>
        revealed[i] ? (
          <span key={i} className={'blank found' + (fresh.includes(i) ? ' pop' : '')}>
            {revealed[i]}
          </span>
        ) : (
          <span key={i} className="blank" aria-hidden="true" />
        )
      )}
    </div>
  );
}
