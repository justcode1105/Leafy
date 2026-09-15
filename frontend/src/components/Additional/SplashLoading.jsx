import React, { Component } from 'react';
import '../styles/SplashLoading.css';
import logo from '../../assets/logo.png';

class Crest extends Component {
  constructor(props) {
    super(props);
    this.circleRefs = [];
  }

  componentDidMount() {
    const { count, center, circleSize, offset, radius, delay } = this.props;
    const offsetToC = offsetTo(center);
    const theta = 2 * Math.PI / count;
    const delta = offset ? theta / 2 : 0;

    Array(count).fill().forEach((_, idx) => {
      const start = getLocation(theta, delta, idx, radius, offsetToC);
      const end = getLocation(theta, delta, idx, radius * 0.5, offsetToC);
      const el = this.circleRefs[idx];

      if (el && window.TweenMax) {
        window.TweenMax.fromTo(el, 1, {
          attr: { r: circleSize, cx: start.x, cy: start.y },
        }, {
          attr: { r: circleSize / 8, cx: end.x, cy: end.y },
          ease: window.Sine.easeInOut,
          delay,
          yoyo: true,
          repeat: -1,
        });
      }
    });
  }

  render() {
    const { count, circleSize, radius, center, offset, fill } = this.props;
    const theta = 2 * Math.PI / count;
    const delta = offset ? theta / 2 : 0;
    const nodes = Array(count).fill();
    const offsetToC = offsetTo(center);

    return (
      <g>
        {nodes.map((_, idx) => {
          const l = getLocation(theta, delta, idx, radius, offsetToC);
          return (
            <circle 
              key={idx}
              ref={el => { this.circleRefs[idx] = el; }}
              cx={l.x} 
              cy={l.y}
              r={circleSize}
              fill={fill}
              strokeWidth={circleSize * 0.2} 
            />
          );
        })}
      </g>
    );
  }
}

function getLocation(theta, delta, idx, r, offsetToC) {
  return polarToCartesian(delta + theta * idx, r, offsetToC);
}

function polarToCartesian(theta, r, offsetToC) {
  const x = r * Math.cos(theta);
  const y = r * Math.sin(theta);
  return offsetToC({ x, y });
}

function offsetTo(center) {
  return function offsetToC({ x, y }) {
    return {
      x: center.x + x,
      y: center.y - y,
    };
  };
}

/**
 * Nucleus Component
 */
class Nucleus extends Component {
  constructor(props) {
    super(props);
    this.circleRef = null;
  }

  componentDidMount() {
    const { r } = this.props;

    if (this.circleRef && window.TweenMax) {
      window.TweenMax.fromTo(this.circleRef, 1, {
        attr: { r: r },
      }, {
        attr: { r: r / 8 },
        ease: window.Sine.easeInOut,
        yoyo: true,
        repeat: -1,
      });
    }
  }

  render() {
    const { x, y, r, fill } = this.props;

    return (
      <circle 
        ref={el => { this.circleRef = el; }}
        cx={x} 
        cy={y}
        r={r}
        fill={fill} 
      />
    );
  }
}

/**
 * Canvas Component
 */
function Canvas({ w, h, children, bgColor = 'transparent' }) {
  const viewBox = [0, 0, w, h].join(' ');
  const styles = {
    display: 'block',
    backgroundColor: bgColor,
    maxWidth: '350px',
    width: '100%',
    height: 'auto',
    margin: '0 auto',
  };

  return (
    <svg version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox={viewBox}
      style={styles}>
      {children}
    </svg>
  );
}

/**
 * Main Splash Export
 */
const s = 200;
const center = { x: s / 2, y: s / 2 };
const circleColor = '#ffffff';
const circleSize = 3;
const amp = 12;
const crests = [
  { count: 8, offset: false },
  { count: 16, offset: false },
  { count: 16, offset: true },
  { count: 16, offset: false },
  { count: 16, offset: true },
  { count: 16, offset: false },
];

export default function SplashLoading() {
  return (
    <div className="splash-container">
      <div className="splash-content">
        <Canvas w={s} h={s}>
          <Nucleus x={center.x} y={center.y}
            r={circleSize}
            fill={circleColor} />

          {
            crests.map(({ count, offset }, idx) => (
              <Crest key={idx}
                count={count}
                circleSize={circleSize}
                radius={amp + amp * idx}
                center={center}
                offset={offset}
                delay={0.8 * (idx + 1) / crests.length}
                fill={circleColor} />
            ))
          }
        </Canvas>
      </div>
    </div>
  );
}