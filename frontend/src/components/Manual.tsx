import { useEffect, useState, type RefObject } from "react";
import "./Manual.css";

type ManualSection = { id: string; title: string };
const sections: ManualSection[] = [
  { id: "what-is-ragre", title: "What RAGRE is" },
  { id: "why", title: "Why it exists" },
  { id: "exam", title: "The exam, the student, the examiner" },
  { id: "data", title: "The data: SciFact" },
  { id: "glossary", title: "Glossary" },
  { id: "how-a-run-works", title: "How a run works" },
  { id: "scores", title: "The scores" },
  { id: "reading-the-page", title: "How to read the benchmark page" },
  { id: "v1", title: "What v1 shows" },
  { id: "limits", title: "What RAGRE cannot tell you" },
  { id: "v2", title: "What is next (v2)" },
];

type ManualProps = { headingRef: RefObject<HTMLHeadingElement | null> };

export default function Manual({ headingRef }: ManualProps) {
  const [active, setActive] = useState(sections[0].id);

  useEffect(() => {
    const nodes = sections.map(section => document.getElementById(section.id)).filter((node): node is HTMLElement => node !== null);
    if (!nodes.length) return;
    const updateActive = () => {
      const marker = Math.min(220, Math.max(120, window.innerHeight * 0.24));
      let current = nodes[0].id;
      for (const node of nodes) {
        if (node.getBoundingClientRect().top <= marker) current = node.id;
        else break;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) current = nodes[nodes.length - 1].id;
      setActive(current);
    };
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => { frame = 0; updateActive(); });
    };
    updateActive();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  const contentsLinks = (className: string) => <nav className={className} aria-label="Manual contents">
    {sections.map(section => <a key={section.id} href={`#manual/${section.id}`} aria-current={active === section.id ? "location" : undefined} onClick={event => { event.preventDefault(); setActive(section.id); const target = `#manual/${section.id}`; if (window.location.hash !== target) window.history.pushState(null, "", target); document.getElementById(section.id)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); }}>{section.title}</a>)}
  </nav>;
  const backButton = <a className="manual-back-button" href="#workspace">← Back to benchmark</a>;

  return <main className="manual-view">
    <div className="manual-layout">
      <aside className="manual-toc-desktop">{contentsLinks("manual-toc")}</aside>
      <div className="manual-content-column">
        <details className="manual-toc-mobile">
          <summary>Contents</summary>
          {contentsLinks("manual-toc")}
        </details>
        <header className="manual-header">
          {backButton}
          <p className="eyebrow">A PLAIN-LANGUAGE GUIDE</p>
          <h1 id="manual-title" ref={headingRef} tabIndex={-1}>RAGRE Manual</h1>
          <p>Start here if retrieval benchmarks and RAG are new to you.</p>
        </header>

        <section id="what-is-ragre" className="manual-card"><h2>What RAGRE is</h2>
          <p>RAGRE is an examiner for search setups. It gives a search setup the same exam every time, checks the answers against an answer key written by experts, and produces scores. Because every run is saved, you can compare two runs and see which finds the right documents more often. It does not write answers and it does not judge chatbots. It only judges how well a search finds the right documents.</p>
        </section>
        <section id="why" className="manual-card"><h2>Why it exists</h2>
          <p>Many AI apps work in two steps: first search a pile of documents for the most relevant ones, then give them to an AI that writes the reply. This is called RAG (Retrieval-Augmented Generation). If the search picks the wrong documents, the AI writes a wrong answer, often a confident one. Most people test this by trying a few questions by hand. RAGRE tests the search step with hundreds of questions and gives numbers, so you can tell whether a change really helped.</p>
        </section>
        <section id="exam" className="manual-card"><h2>The exam, the student, the examiner</h2>
          <p>The exam is a dataset: here, SciFact. The student is a search setup: an embedding model plus a database search. The examiner is RAGRE. One exam can test many setups.</p>
        </section>
        <section id="data" className="manual-card"><h2>The data: SciFact</h2>
          <p>SciFact has 5,183 abstracts (summaries of scientific papers), 300 claims (one-sentence scientific statements) and an answer key saying which abstracts are correct for each claim. Experts wrote the key. RAGRE uses the same 300 claims in every run so results are fair to compare.</p>
        </section>
        <section id="glossary" className="manual-card"><h2>Glossary</h2>
          <dl className="manual-glossary">
            <div><dt>Abstract</dt><dd>a short summary of a scientific paper. The pile the search looks through.</dd></div>
            <div><dt>Claim</dt><dd>a one-sentence scientific statement given to the search as the question.</dd></div>
            <div><dt>Answer key</dt><dd>the list of which abstracts are correct for each claim.</dd></div>
            <div><dt>Ranked list</dt><dd>the search result, best guess first. RAGRE uses the top 10.</dd></div>
            <div><dt>Embedding</dt><dd>a list of numbers that captures the meaning of a text. Similar meanings give similar numbers. Ours have 384 numbers.</dd></div>
            <div><dt>Embedding model</dt><dd>the small AI that turns text into those numbers. It does not chat or write answers. v1 compares MiniLM L6 and MiniLM L12.</dd></div>
            <div><dt>Search setup</dt><dd>the whole combination that produces a ranked list.</dd></div>
            <div><dt>Top-k / @k</dt><dd>only look at the first k results. Recall@5 grades only the top 5.</dd></div>
            <div><dt>Run</dt><dd>one full pass of all 300 claims through one setup, saved with its scores.</dd></div>
            <div><dt>Baseline</dt><dd>the run you compare other runs against.</dd></div>
          </dl>
        </section>
        <section id="how-a-run-works" className="manual-card"><h2>How a run works</h2>
          <p>1. Take a claim. 2. Turn it into numbers. 3. Find the 10 closest abstracts. 4. Check the answer key. 5. Score the claim. 6. Repeat for all 300 and average. Example: claim 1 is "0-dimensional biomaterials show inductive properties." The correct abstract (31715818) was ranked 3rd by L6 and 5th by L12, so its reciprocal rank is 1/3 and 1/5.</p>
        </section>
        <section id="scores" className="manual-card"><h2>The scores</h2>
          <ul>
            <li>Recall@k: of the correct abstracts, how many were in the top k? Did the search find what it should have?</li>
            <li>Precision@k: of the k results shown, how many were correct? How clean was the list?</li>
            <li>MRR (Mean Reciprocal Rank): 1 divided by the position of the first correct result, averaged over claims. 1st place scores 1, 2nd 0.5, 3rd 0.33.</li>
            <li>nDCG@k: how good the whole ranking is, from 0 to 1 (1 is perfect). It rewards correct results near the top. It is the standard score for SciFact.</li>
            <li>p50 / p95 latency: how long a search takes. p50 is the typical time; p95 is the time that 95 out of 100 searches beat.</li>
            <li>Why several k values: @1 asks if the best answer came first, @5 matches how many RAG apps pass a few passages to the AI, @10 shows whether the answer was found at all. A setup can win at one and lose at another.</li>
          </ul>
        </section>
        <section id="reading-the-page" className="manual-card"><h2>How to read the benchmark page</h2>
          <ul>
            <li>Runs list: each saved run with its headline scores.</li>
            <li>Run detail: scores for one run, then every claim. Click a claim to see the ranked list and where the correct abstract landed.</li>
            <li>Compare: pick two runs. See the change in every score, plus which claims improved, got worse or stayed the same.</li>
            <li>"Weak only" shows claims where the first correct result was not first.</li>
            <li>A tie in the averages does not mean nothing changed: in v1, L12 improved 55 claims and regressed 51.</li>
          </ul>
        </section>
        <section id="v1" className="manual-card"><h2>What v1 shows</h2>
          <p>On SciFact, MiniLM L12 gives no meaningful quality gain over L6 and is slower at the 95th percentile (35 ms vs 18 ms). This is a SciFact result only; it says nothing about other documents.</p>
        </section>
        <section id="limits" className="manual-card"><h2>What RAGRE cannot tell you</h2>
          <p>Whether answers written by an AI are good, whether a setup works on other kinds of documents, or that any setup is best everywhere. It also inherits mistakes in the answer key: a correct abstract the experts never labeled counts as a miss.</p>
        </section>
        <section id="v2" className="manual-card"><h2>What is next (v2)</h2>
          <p>Bring your own dataset and models.</p>
        </section>
        <div className="manual-bottom">{backButton}</div>
      </div>
    </div>
  </main>;
}
