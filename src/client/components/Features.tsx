import { ArrowDown, Plus, Terminal } from 'lucide-react';
import { ALSO, FEATURES } from '../features/index.js';

interface FeaturesProps {
  creating: boolean;
  onNewBoard: () => void;
  onConnect: () => void;
}

export function Features({ creating, onNewBoard, onConnect }: FeaturesProps) {
  return (
    <section className="features" id="features" aria-labelledby="features-title">
      <h2 id="features-title"><a href="#features">What you can do together <ArrowDown aria-hidden/></a></h2>
      {FEATURES.map(({ title, body, clip, still, alt }) => (
        <article key={title}>
          <div>
            <h3>{title}</h3>
            <p>{body}</p>
          </div>
          <picture>
            <source media="(prefers-reduced-motion: reduce)" srcSet={still}/>
            <img src={clip} alt={alt} width="960" height="600" loading="lazy" decoding="async"/>
          </picture>
        </article>
      ))}
      <ul>{ALSO.map((item) => <li key={item}>{item}</li>)}</ul>
      <div className="features-start">
        <button className="primary" disabled={creating} onClick={onNewBoard}><Plus/>{creating ? 'Creating…' : 'New board'}</button>
        <button onClick={onConnect}><Terminal/>Connect your AI</button>
      </div>
    </section>
  );
}
