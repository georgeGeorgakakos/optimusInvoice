/** About.tsx — /about: the research behind OptimusInvoice. The text is in lib/research.ts. */
import Swarm from "@/components/about/Swarm";
import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { GITHUB, PAPERS, PROJECTS, RESEARCHER, TOPICS, type Paper } from "@/lib/research";
import { ArrowUpRight, Check, Copy, Quote } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

const Out = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-medium text-indigo-700 underline decoration-indigo-300 underline-offset-4 hover:decoration-indigo-700">{children}<ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden /></a>;
const Title = ({ id, children }: { id: string; children: React.ReactNode }) => <h2 id={id} className="font-heading text-2xl font-extrabold tracking-tight text-slate-900">{children}</h2>;

function Publication({ p }: { p: Paper }) {
    const [open, setOpen] = useState(false), [done, setDone] = useState(false);
    const copy = async () => { try { await navigator.clipboard.writeText(p.bibtex); setDone(true); setTimeout(() => setDone(false), 2000); } catch { toast.info("Select the text and copy it with Ctrl+C"); } };
    return (
        <li id={p.id} className="scroll-mt-24 py-6 target:bg-indigo-50 sm:grid sm:grid-cols-[5rem_1fr] sm:gap-6">
            <p className="font-heading text-lg font-bold tabular-nums text-slate-500">{p.year}</p>
            <div className="min-w-0 max-w-3xl space-y-1.5">
                <h3 className="text-lg font-semibold leading-snug text-slate-900 text-balance">{p.title}</h3>
                <p className="text-slate-700">{p.authors.map((a, i) => <span key={a}>{i > 0 && ", "}{a === "G. Georgakakos" ? <strong className="text-slate-900">{a}</strong> : a}</span>)}</p>
                <p className="text-slate-600"><span className="font-medium text-slate-800">{p.venue}</span>. {p.detail}</p>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-sm">
                    {p.doi && <Out href={`https://doi.org/${p.doi}`}>Read the paper</Out>}
                    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex items-center gap-1.5 rounded font-medium text-slate-700 hover:text-slate-950"><Quote className="h-3.5 w-3.5" aria-hidden /> {open ? "Hide BibTeX" : "Cite"}</button>
                </div>
                {open && <div className="relative pt-2"><pre className="overflow-x-auto rounded-lg bg-slate-900 p-4 pt-12 text-[13px] leading-relaxed text-slate-100">{p.bibtex}</pre><Button size="sm" variant="secondary" className="absolute right-3 top-4" onClick={() => void copy()}>{done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {done ? "Copied" : "Copy"}</Button></div>}
            </div>
        </li>
    );
}

export default function About() {
    return (
        <DashboardLayout>
            <div className="mx-auto max-w-6xl space-y-16 pb-16">
                <header className="grid items-center gap-10 rounded-2xl bg-slate-900 px-6 py-10 text-slate-200 sm:px-10 lg:grid-cols-[1.15fr_1fr] lg:gap-14 lg:py-14">
                    <div className="space-y-7">
                        <div><p className="font-heading text-lg font-bold text-white">{RESEARCHER.name}</p><p lang="el" className="text-slate-400">{RESEARCHER.greek}</p></div>
                        <h1 className="font-heading text-4xl font-extrabold leading-[1.1] tracking-tight text-white text-balance sm:text-5xl">Data that everyone can use, with nobody in the middle.</h1>
                        <p className="max-w-[34rem] text-[17px] leading-relaxed text-slate-300">Research on decentralized data management: how data and knowledge can be stored, found and trusted across many organisations, from the cloud to small devices at the edge.</p>
                        <dl className="space-y-3 border-t border-slate-700 pt-6 text-[15px]">{RESEARCHER.places.map(([short, name]) => <div key={short}><dt className="font-semibold text-white">{short}</dt><dd className="text-slate-300">{name}</dd></div>)}</dl>
                    </div>
                    <div className="flex justify-center"><Swarm /></div>
                </header>

                <section aria-labelledby="questions">
                    <Title id="questions">Five questions</Title>
                    <ul className="mt-4 divide-y divide-slate-200 border-y border-slate-200">{TOPICS.map(t => { const paper = PAPERS.find(p => p.id === t.paper); return (
                        <li key={t.title} className="grid gap-x-10 gap-y-3 py-7 lg:grid-cols-[1fr_1.15fr]">
                            <div><p className="text-sm font-semibold text-indigo-700">{t.title}</p><h3 className="mt-1 font-heading text-xl font-bold leading-snug text-slate-900 text-balance">{t.question}</h3></div>
                            <div className="space-y-3"><p className="max-w-prose leading-relaxed text-slate-700">{t.answer}</p><p className="flex flex-wrap gap-x-5 gap-y-1 text-sm">{t.software.map(s => <Out key={s.name} href={`${GITHUB}/${s.repo}`}>{s.name}</Out>)}{paper && <a href={`#${paper.id}`} className="font-medium text-slate-700 underline decoration-slate-300 underline-offset-4 hover:decoration-slate-700">Paper: {paper.venue.replace("32nd ICE IEEE/ITMC Conference", "ICE 2026")}</a>}</p></div>
                        </li>); })}</ul>
                </section>

                <section aria-labelledby="papers">
                    <Title id="papers">Publications</Title>
                    <ol className="mt-2 divide-y divide-slate-200">{PAPERS.map(p => <Publication key={p.id} p={p} />)}</ol>
                </section>

                <section aria-labelledby="projects" className="grid gap-x-14 gap-y-8 lg:grid-cols-[1.4fr_1fr]">
                    <div>
                        <Title id="projects">European research projects</Title>
                        <ul className="mt-5 space-y-6">{PROJECTS.map(p => <li key={p.name}><h3 className={`font-heading font-bold text-slate-900 ${p.main ? "text-xl" : "text-lg"}`}>{p.url ? <Out href={p.url}>{p.name}</Out> : p.name}</h3><p className="mt-1 max-w-prose text-slate-700">{p.about}</p>{p.grant && <p className="mt-0.5 text-sm text-slate-500">{p.grant}</p>}</li>)}</ul>
                    </div>
                    <div className="space-y-6 self-start rounded-2xl bg-slate-100 p-7">
                        <div className="flex flex-wrap items-center gap-7"><img src="/logos/imu.png" alt="Information Management Unit" className="h-11 w-auto" /><img src="/logos/iccs.png" alt="Institute of Communication and Computer Systems" className="h-16 w-16" /></div>
                        <p className="leading-relaxed text-slate-700">OptimusInvoice is a research prototype. The code is open, and so are the guides that explain how it works and which papers it builds on.</p>
                        <p className="flex flex-col items-start gap-2"><Out href={GITHUB}>All repositories</Out><Out href={`${GITHUB}/optimusInvoice#guides`}>Guides of OptimusInvoice</Out></p>
                    </div>
                </section>
            </div>
        </DashboardLayout>
    );
}
