import { useEffect, useRef, useState } from 'react';
import { EventBus } from './game/EventBus';

interface LogLine {
  id: number;
  text: string;
  kind: 'narrative' | 'system' | 'dice';
}

const MAX_LINES = 120;
let _id = 0;

export function LogView() {
  const [lines, setLines] = useState<LogLine[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const addLine = (text: string, kind: LogLine['kind']) => {
      setLines((prev) => {
        const next = kind === 'narrative'
          ? [...prev, { id: _id++, text: '', kind: 'narrative' as const }, { id: _id++, text, kind }]
          : [...prev, { id: _id++, text, kind }];
        return next.length > MAX_LINES ? next.slice(next.length - MAX_LINES) : next;
      });
    };

    const onNarrative = (text: string) => addLine(text, 'narrative');
    const onSystem = (text: string) => {
      const kind: LogLine['kind'] = text.startsWith('🎲') ? 'dice' : 'system';
      addLine(text, kind);
    };

    EventBus.on('narrative', onNarrative);
    EventBus.on('system-msg', onSystem);
    return () => {
      EventBus.off('narrative', onNarrative);
      EventBus.off('system-msg', onSystem);
    };
  }, []);

  // Auto-scroll to bottom whenever lines change
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lines]);

  return (
    <div id="log-view">
      {lines.map((line) => (
        <div key={line.id} className={`log-line log-${line.kind}`}>
          {line.text}
        </div>
      ))}
      <div ref={bottomRef} />
    </div>
  );
}
