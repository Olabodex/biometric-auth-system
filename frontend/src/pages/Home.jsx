import { useState } from "react";
import { Link } from "react-router-dom";
import "./home.css";

const steps = [
  ["Capture", "Browser · face-api.js", "The camera looks for one face and an open–closed–open blink sequence. The browser extracts 128 numbers from the face. Video stays on your device."],
  ["Match", "FastAPI · PostgreSQL", "The server decrypts the enrolled template and calculates Euclidean distance. A lower distance means a closer match. The browser reports liveness, so a modified client could misreport it."],
  ["Authorize", "Web3.py · Solidity", "The server checks a single-use transfer request and signs with its verifier key. The contract checks the sender’s stored template hash and balance. It trusts the verifier to perform the face match."],
  ["Audit", "Ethereum · Sepolia", "Open a receipt on Etherscan to inspect the public transaction. Wallet addresses, template hashes and storage references remain on-chain even after a local profile is deleted."],
];

// Illustration only. Contour lines are generated from a synthetic face surface.
function FaceMap() {
  const curves = [];
  for (let j = -44; j <= 44; j++) {
    const y = j / 45;
    const points = [];
    for (let i = -55; i <= 55; i++) {
      const u = i / 55;
      const x = u * Math.sqrt(1-y*y) * (1 - 0.25*Math.max(y, 0));
      const bump = (cx,cy,w,h) => Math.exp(-(((Math.abs(x)-cx)/w)**2 + ((y-cy)/h)**2));
      const z = Math.sqrt(Math.max(0,1-u*u)*(1-y*y))
        + 0.35*bump(0,0.09,0.14,0.32) + 0.24*bump(0,0.2,0.19,0.09)
        - 0.22*bump(0.39,-0.08,0.22,0.085) + 0.12*bump(0.39,-0.22,0.3,0.07)
        + 0.12*bump(0.48,0.14,0.23,0.15) + 0.14*bump(0,0.41,0.33,0.045)
        + 0.12*bump(0,0.51,0.26,0.05) + 0.1*bump(0,0.77,0.32,0.1);
      points.push([(215+x*119-z*33).toFixed(1),(203+y*163-z*30).toFixed(1)].join(","));
    }
    curves.push(<polyline key={j} points={points.join(" ")} stroke="url(#mesh)" strokeDasharray={j%4 ? "1 2" : undefined} />);
  }
  return <svg className="face-map" viewBox="0 0 400 400" fill="none" aria-hidden="true">
    <defs><linearGradient id="mesh"><stop stopColor="#5066ff"/><stop offset=".45" stopColor="#a7edff"/><stop offset="1" stopColor="#4763df"/></linearGradient></defs>
    <circle cx="200" cy="200" r="183" stroke="currentColor" opacity=".2" strokeDasharray="2 6"/>
    {curves}
    <path stroke="currentColor" strokeWidth="2" d="M48 88V48H88 M312 48H352V88 M48 312V352H88 M312 352H352V312"/>
    <path className="scan-line" stroke="#65f2d3" d="M43 195H357"/>
  </svg>;
}

export default function Home() {
  const [distance, setDistance] = useState(0.34);
  const [step, setStep] = useState(0);
  return <div className="home">
    <section className="intro">
      <div>
        <div className="eyebrow"><i /> Ethereum Sepolia · Interactive demo</div>
        <h1>Authorize a transfer<br/><em>with your face.</em></h1>
        <p>Enroll with a webcam, add simulated BIO credits and approve a transfer. Follow the receipt from your browser to Ethereum.</p>
        <div className="home-actions">
          <Link className="cta" to="/enroll">Launch demo <span>↗</span></Link>
          <a className="secondary" href="https://github.com/Olabodex/biometric-auth-system" target="_blank" rel="noreferrer">View source</a>
        </div>
        <small>No wallet extension or real funds required.</small>
      </div>
      <FaceMap />
    </section>
    <section className="flow">
      <div className="eyebrow">System architecture</div>
      <h2>How a transfer works</h2>
      <div className="steps">{steps.map(([name],i) =>
        <button key={name} aria-pressed={step===i} onClick={()=>setStep(i)}><span>0{i+1}</span>{name}</button>)}</div>
      <div className="flow-detail" aria-live="polite"><strong>{steps[step][1]}</strong><p>{steps[step][2]}</p></div>
      <a href="https://sepolia.etherscan.io/address/0x0F6447f4e1317eeCa9Ae949Ae5DD5397C697b71b" target="_blank" rel="noreferrer">Inspect the Sepolia contract ↗</a>
    </section>
    <details className="guide simulator">
      <summary>Try a face match without a camera</summary>
      <p className="fine">Illustration only. Move the slider to see how the default matching threshold affects a decision. No data is sent.</p>
      <label>Euclidean distance · {distance.toFixed(2)}
        <input type="range" min="0" max="1" step="0.01" value={distance} onChange={e => setDistance(Number(e.target.value))}/>
      </label>
      <output aria-live="polite">{distance <= 0.55 ? "Match · within 0.55" : "Blocked · above 0.55"}</output>
    </details>
  </div>;
}
