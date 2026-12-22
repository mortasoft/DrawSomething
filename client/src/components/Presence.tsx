import React, { useEffect, useRef, useState } from 'react';

/** Must match the presence-leaving animations in index.css */
const EXIT_MS = 160;

interface PresenceProps {
  children: React.ReactNode;
}

/**
 * Keeps a modal mounted while its exit animation plays.
 * Usage: <Presence>{open && <SomeModal />}</Presence>
 */
export const Presence: React.FC<PresenceProps> = ({ children }) => {
  const present = Boolean(children);
  const lastChildren = useRef<React.ReactNode>(null);
  const [mounted, setMounted] = useState(present);

  if (present) {
    lastChildren.current = children;
    if (!mounted) setMounted(true);
  }

  useEffect(() => {
    if (present || !mounted) return;
    const timer = setTimeout(() => {
      lastChildren.current = null;
      setMounted(false);
    }, EXIT_MS);
    return () => clearTimeout(timer);
  }, [present, mounted]);

  if (!present && !mounted) return null;

  // While leaving it shows the last content, and can no longer be used
  return (
    <div
      className={present ? 'contents' : 'contents presence-leaving'}
      inert={!present}
    >
      {present ? children : lastChildren.current}
    </div>
  );
};
