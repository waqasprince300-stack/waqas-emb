import React from 'react';

export default function Loader({ size = 18 }) {
  const px = Number(size) || 18;
  return (
    <span
      className="sg-mini-spinner"
      role="status"
      aria-label="Loading"
      style={{
        width: px,
        height: px,
      }}
    />
  );
}
