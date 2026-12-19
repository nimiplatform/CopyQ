import React from 'react';

interface CopyQLogoProps {
  readonly className?: string;
}

/**
 * Authentic CopyQ scissors-and-clipboard emblem preserving upstream mint (#7fca9b) handles.
 */
export const CopyQLogo: React.FC<CopyQLogoProps> = ({ className = 'h-7 w-7' }) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="4"
        y="8"
        width="56"
        height="52"
        rx="12"
        fill="var(--cq-surface-elevated)"
        stroke="var(--cq-border-strong)"
        strokeWidth="2.5"
      />
      <rect
        x="21"
        y="3"
        width="22"
        height="10"
        rx="4"
        fill="#7fca9b"
        stroke="#14201a"
        strokeWidth="2"
      />
      <g transform="translate(8, 12) scale(0.75)">
        <g transform="matrix(4,0,0,4,0.003165,-4144.8266)">
          <path
            d="m 7.4679632,4.2456918 a 3.2699957,3.2699957 0 1 1 -6.53999136,0 3.2699957,3.2699957 0 1 1 6.53999136,0 z"
            transform="matrix(-0.68609744,0,0,0.68609744,14.00029,1037.9305)"
            fill="none"
            stroke="#14201a"
            strokeWidth="4.37"
            strokeLinejoin="round"
          />
          <path
            d="m 8.2176707,1043.1885 c -5.8306739,3.1677 -2.3576257,7.3714 -2.3576257,7.3714 1.0551556,-2.1255 3.5999494,-6.2732 3.5999494,-6.2732 0,0 -0.9210244,-0.7529 -1.2423237,-1.0982 z"
            fill="#f4f7f5"
            stroke="#14201a"
            strokeWidth="1.3"
          />
          <path
            d="m 7.4679632,4.2456918 a 3.2699957,3.2699957 0 1 1 -6.53999136,0 3.2699957,3.2699957 0 1 1 6.53999136,0 z"
            transform="matrix(0.68609744,0,0,0.68609744,1.9976001,1037.9305)"
            fill="none"
            stroke="#14201a"
            strokeWidth="4.37"
            strokeLinejoin="round"
          />
          <path
            d="m 7.7802226,1043.1885 c 5.8306744,3.1677 2.3576254,7.3714 2.3576254,7.3714 -1.0551554,-2.1255 -3.5999493,-6.2732 -3.5999493,-6.2732 0,0 0.9210245,-0.7529 1.2423239,-1.0982 z"
            fill="#ffffff"
            stroke="#14201a"
            strokeWidth="1.3"
          />
          <path
            d="m 7.4679632,4.2456918 a 3.2699957,3.2699957 0 1 1 -6.53999136,0 3.2699957,3.2699957 0 1 1 6.53999136,0 z"
            transform="matrix(-0.68609744,0,0,0.68609744,14.00029,1037.9305)"
            fill="none"
            stroke="#7fca9b"
            strokeWidth="2.67"
            strokeLinejoin="round"
          />
          <path
            d="m 7.4679632,4.2456918 a 3.2699957,3.2699957 0 1 1 -6.53999136,0 3.2699957,3.2699957 0 1 1 6.53999136,0 z"
            transform="matrix(0.68609744,0,0,0.68609744,1.9976001,1037.9305)"
            fill="none"
            stroke="#7fca9b"
            strokeWidth="2.67"
            strokeLinejoin="round"
          />
        </g>
      </g>
    </svg>
  );
};
