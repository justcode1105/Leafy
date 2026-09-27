import React, { Component } from 'react';
import '../styles/SplashLoading.css';

/* ------------------------------------------------------------------ */
/*  Load GSAP once (TweenMax + Sine ease)                              */
/* ------------------------------------------------------------------ */
const GSAP_URL = 'https://cdnjs.cloudflare.com/ajax/libs/gsap/2.1.3/TweenMax.min.js';

function loadGsap() {
  if (window.TweenMax && window.Sine) return Promise.resolve();
  if (loadGsap._promise) return loadGsap._promise;

  loadGsap._promise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GSAP_URL;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = reject;
    document.head.appendChild(s);
  });
  return loadGsap._promise;
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */
function offsetTo(center) {
  return ({ x, y }) => ({ x: center.x + x, y: center.y - y });
}

function polarToCartesian(theta, r, offsetToC) {
  return offsetToC({ x: r * Math.cos(theta), y: r * Math.sin(theta) });
}

function getLocation(theta, delta, idx, r, offsetToC) {
  return polarToCartesian(delta + theta * idx, r, offsetToC);
}

/* ------------------------------------------------------------------ */
/*  Crest – ring of pulsing dots                                       */
/* ------------------------------------------------------------------ */
class Crest extends Component {
  constructor(props) {
    super(props);
    this.circleRefs = [];
    this.tweens = [];
    this._mounted = false;
  }

  componentDidMount() {
    this._mounted = true;
    loadGsap().then(() => {
      if (!this._mounted) return;                 // unmounted while loading
      this.startTweens();
    }).catch(err => {
      // GSAP failed to load – leave circles static rather than crash
      console.warn('[SplashLoading] GSAP failed to load:', err);
    });
  }

  componentWillUnmount() {
    this._mounted = false;
    this.tweens.forEach(t => t && t.kill());
    this.tweens = [];
    this.circleRefs = [];
  }

  startTweens() {
    const { count, center, circleSize, offset, radius, delay } = this.props;
    const offsetToC = offsetTo(center);
    const theta = 2 * Math.PI / count;
    const delta = offset ? theta / 2 : 0;

    for (let idx = 0; idx < count; idx++) {
      const el = this.circleRefs[idx];
      if (!el) continue;

      const start = getLocation(theta, delta, idx, radius, offsetToC);
      const end   = getLocation(theta, delta, idx, radius * 0.5, offsetToC);

      const tween = window.TweenMax.fromTo(
        el,
        1,
        { attr: { r: circleSize, cx: start.x, cy: start.y } },
        {
          attr: { r: circleSize / 8, cx: end.x, cy: end.y },
          ease: window.Sine.easeInOut,
          delay,
          yoyo: true,
          repeat: -1,
        }
      );

      this.tweens.push(tween);
    }
  }

  render() {
    const { count, circleSize, radius, center, offset, fill } = this.props;
    const theta = 2 * Math.PI / count;
    const delta = offset ? theta / 2 : 0;
    const offsetToC = offsetTo(center);

    const nodes = [];
    for (let idx = 0; idx < count; idx++) {
      const l = getLocation(theta, delta, idx, radius, offsetToC);
      nodes.push(
        <circle
          key={idx}
          ref={el => { this.circleRefs[idx] = el; }}
          cx={l.x}
          cy={l.y}
          r={circleSize}
          fill={fill}
        />
      );
    }

    return <g>{nodes}</g>;
  }
}

/* ------------------------------------------------------------------ */
/*  Nucleus – the centre dot                                           */
/* ------------------------------------------------------------------ */
class Nucleus extends Component {
  constructor(props) {
    super(props);
    this.circleRef = null;
    this.tween = null;
    this._mounted = false;
  }

  componentDidMount() {
    this._mounted = true;
    loadGsap().then(() => {
      if (!this._mounted || !this.circleRef) return;
      const { r } = this.props;
      this.tween = window.TweenMax.fromTo(
        this.circleRef,
        1,
        { attr: { r } },
        {
          attr: { r: r / 8 },
          ease: window.Sine.easeInOut,
          yoyo: true,
          repeat: -1,
        }
      );
    }).catch(() => {});
  }

  componentWillUnmount() {
    this._mounted = false;
    if (this.tween) { this.tween.kill(); this.tween = null; }
    this.circleRef = null;
  }

  render() {
    const { x, y, r, fill } = this.props;
    return (
      <circle
        ref={el => { this.circleRef = el; }}
        cx={x} cy={y} r={r} fill={fill}
      />
    );
  }
}

/* ------------------------------------------------------------------ */
/*  Canvas – SVG wrapper                                               */
/* ------------------------------------------------------------------ */
function Canvas({ w, h, children, bgColor = 'transparent' }) {
  const styles = {
    display: 'block',
    backgroundColor: bgColor,
    maxWidth: '350px',
    width: '100%',
    height: 'auto',
    margin: '0 auto',
  };

  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${w} ${h}`}
      style={styles}
    >
      {children}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Splash                                                             */
/* ------------------------------------------------------------------ */
const S = 200;
const CENTER = { x: S / 2, y: S / 2 };
const CIRCLE_COLOR = '#ffffff';
const CIRCLE_SIZE = 3;
const AMP = 12;

const CRESTS = [
  { count: 8,  offset: false },
  { count: 16, offset: false },
  { count: 16, offset: true  },
  { count: 16, offset: false },
  { count: 16, offset: true  },
  { count: 16, offset: false },
];

export default function SplashLoading() {
  return (
    <div className="splash-container">
      <div className="splash-content">
        <Canvas w={S} h={S}>
          <Nucleus
            x={CENTER.x}
            y={CENTER.y}
            r={CIRCLE_SIZE}
            fill={CIRCLE_COLOR}
          />

          {CRESTS.map(({ count, offset }, idx) => (
            <Crest
              key={idx}
              count={count}
              circleSize={CIRCLE_SIZE}
              radius={AMP + AMP * idx}
              center={CENTER}
              offset={offset}
              delay={0.8 * (idx + 1) / CRESTS.length}
              fill={CIRCLE_COLOR}
            />
          ))}
        </Canvas>
      </div>
    </div>
  );
}