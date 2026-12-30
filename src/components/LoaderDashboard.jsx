import React, { useEffect, useState } from 'react';

const LoaderDashboard = ({ height = 40, width = 40, message = '' }) => {
  const numericHeight = Number(height) || 40;
  const isCompact = numericHeight < 24;
  const [isSlowWait, setIsSlowWait] = useState(false);

  useEffect(() => {
    if (isCompact) return undefined;
    const timer = setTimeout(() => {
      setIsSlowWait(true);
    }, 2200);
    return () => clearTimeout(timer);
  }, [isCompact]);

  if (isCompact) {
    const dotSize = Math.max(5, Math.min(8, Math.round((Number(width) || 24) / 3.5)));
    return (
      <span className="sg-inline-wave" role="status" aria-label={message || 'Loading'}>
        <span style={{ width: dotSize, height: dotSize }} />
        <span style={{ width: dotSize, height: dotSize }} />
        <span style={{ width: dotSize, height: dotSize }} />
      </span>
    );
  }

  return (
    <div className="sg-calm-loader" role="status" aria-live="polite">
      <div className="sg-calm-emblem" aria-hidden="true">
        <span className="sg-calm-ring sg-calm-ring--outer" />
        <span className="sg-calm-ring sg-calm-ring--inner" />
        <span className="sg-calm-core" />
      </div>
      <div className="sg-calm-shimmer-track" aria-hidden="true">
        <span className="sg-calm-shimmer-fill" />
      </div>
      <div className="sg-calm-caption">
        {isSlowWait
          ? 'Connection thori slow hai — data mehfooz tareeqe se load ho raha hai…'
          : message || 'Loading workspace…'}
      </div>
    </div>
  );
};

export default LoaderDashboard;
