import React, { useEffect, useRef } from 'react';
import 'katex/dist/katex.min.css';

const delimiters = [
  { left: '$$', right: '$$', display: true },
  { left: '$', right: '$', display: false },
  { left: '\\(', right: '\\)', display: false },
  { left: '\\[', right: '\\]', display: true },
];
const inlineDelimiters = delimiters.map((delimiter) => ({ ...delimiter, display: false }));

export function MathText({ text, className, inline = false }) {
  const preview = useRef(null);

  useEffect(() => {
    const element = preview.current;
    element.textContent = text;
    if (!text.includes('$') && !text.includes('\\(') && !text.includes('\\[')) return;

    let cancelled = false;
    import('katex/contrib/auto-render').then(({ default: renderMathInElement }) => {
      if (!cancelled) renderMathInElement(element, {
        delimiters: inline ? inlineDelimiters : delimiters,
        throwOnError: false,
        trust: false,
        maxSize: 20,
      });
    }).catch(() => {
      // The plain text remains visible if the math renderer cannot load.
    });
    return () => { cancelled = true; };
  }, [text, inline]);

  return <span className={className} ref={preview} />;
}

export function MathPreview({ text, placeholder }) {
  return (
    <div className="math-preview">
      {text.trim() ? <MathText text={text} /> : <span className="muted">{placeholder}</span>}
    </div>
  );
}
