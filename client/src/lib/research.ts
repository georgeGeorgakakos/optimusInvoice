/**
 * research.ts — the text of the page About (/about). Research only.
 * A new paper or project is one entry here. The page needs no change.
 */
export const GITHUB = "https://github.com/georgeGeorgakakos";

export const RESEARCHER = {
    name: "George Georgakakos",
    greek: "Γιώργος Γεωργακάκος",
    places: [
        ["AUEB", "Athens University of Economics and Business"],
        ["ICCS", "Institute of Communication and Computer Systems, National Technical University of Athens"],
    ],
} as const;

export interface Topic { title: string; question: string; answer: string; paper?: string; software: { name: string; repo?: string }[] }
/** `paper` is the id of an entry in PAPERS. */
export const TOPICS: Topic[] = [
    { title: "Data without a centre", question: "Can organisations share a database that none of them owns?", answer: "OptimusDB is a data store in which every node is equal. Nodes find each other, copy documents between them and answer questions together.", paper: "aina2025", software: [{ name: "OptimusDB", repo: "optimusdb" }] },
    { title: "Shared knowledge", question: "How do you find data that is kept in many places?", answer: "A decentralized catalogue describes what exists and where. It was studied on the telemetry of renewable energy parks.", paper: "centeris2025", software: [{ name: "OptimusDDC", repo: "optimusddc" }] },
    { title: "Trust in a swarm", question: "Which node can be relied on, when nobody is in charge?", answer: "Trust is based on what was really observed about each node. The observations are stored in the swarm itself.", paper: "ice2026", software: [{ name: "k3s-metrics-gateway", repo: "k3s-metrics-gateway" }, { name: "optimusIssuer", repo: "optimusIssuer" }] },
    { title: "Energy at the edge", question: "How much power does a small device really use?", answer: "Readings come from the operating system of a Raspberry Pi. Where the board can't measure, a model estimates, and the result says so.", software: [{ name: "PiEnergyMetrics_estimator", repo: "PiEnergyMetrics_estimator" }] },
    { title: "AI on ordinary computers", question: "Can each location read its own documents, with no cloud service?", answer: "OptimusInvoice, this app, is the prototype. Open-weight models run on the CPU, and approved invoices reach the other locations through OptimusDB.", software: [{ name: "OptimusInvoice", repo: "optimusInvoice" }] },
];

export interface Paper { id: string; year: number; title: string; authors: string[]; venue: string; detail: string; doi?: string; bibtex: string }
export const PAPERS: Paper[] = [
    {
        id: "ice2026", year: 2026, title: "Trustworthy Data Management in Swarm Computing",
        authors: ["Y. Verginadis", "P. Kochovski", "G. Lagos", "G. Georgakakos", "A. Tsagkaropoulos", "D. Kounoudis", "V. Stankovski"],
        venue: "32nd ICE IEEE/ITMC Conference", detail: "Porto, 22–24 June 2026",
        bibtex: `@inproceedings{verginadis2026trustworthy,
  author    = {Verginadis, Y. and Kochovski, P. and Lagos, G. and Georgakakos, G. and Tsagkaropoulos, A. and Kounoudis, D. and Stankovski, V.},
  title     = {Trustworthy Data Management in Swarm Computing},
  booktitle = {32nd ICE IEEE/ITMC Conference},
  address   = {Porto, Portugal},
  year      = {2026}
}`,
    },
    {
        id: "centeris2025", year: 2025, title: "Decentralized Knowledge Sharing for Renewable Energy Assets",
        authors: ["G. Georgakakos", "Y. Verginadis"],
        venue: "CENTERIS 2025", detail: "Procedia Computer Science, vol. 278, pp. 582–589, published 2026", doi: "10.1016/j.procs.2026.03.027",
        bibtex: `@article{georgakakos2026knowledge,
  author  = {Georgakakos, George and Verginadis, Yiannis},
  title   = {Decentralized Knowledge Sharing for Renewable Energy Assets},
  journal = {Procedia Computer Science},
  volume  = {278},
  pages   = {582--589},
  year    = {2026},
  note    = {CENTERIS 2025},
  doi     = {10.1016/j.procs.2026.03.027}
}`,
    },
    {
        id: "aina2025", year: 2025, title: "A Novel Data Store Supporting the Decentralized Data Management in the Cloud Computing Continuum",
        authors: ["G. Georgakakos", "Y. Verginadis"],
        venue: "AINA 2025", detail: "Springer LNDECT, vol. 250, pp. 408–417", doi: "10.1007/978-3-031-87778-0_40",
        bibtex: `@inproceedings{georgakakos2025datastore,
  author    = {Georgakakos, George and Verginadis, Yiannis},
  title     = {A Novel Data Store Supporting the Decentralized Data Management in the Cloud Computing Continuum},
  booktitle = {Advanced Information Networking and Applications (AINA 2025)},
  editor    = {Barolli, Leonard},
  series    = {Lecture Notes on Data Engineering and Communications Technologies},
  volume    = {250},
  pages     = {408--417},
  publisher = {Springer},
  year      = {2025},
  doi       = {10.1007/978-3-031-87778-0_40}
}`,
    },
];

export const PROJECTS: { name: string; about: string; grant?: string; url?: string; main?: boolean }[] = [
    { name: "Swarmchestrate", about: "Applications that organise themselves as swarms, from the cloud to the edge. OptimusDB and OptimusDDC were developed here.", grant: "Horizon Europe, 101135012", url: "https://cordis.europa.eu/project/id/101135012", main: true },
    { name: "ExtremeXP", about: "Data analysis as a series of experiments, with the user's experience in the loop.", grant: "Horizon Europe, 101093164", url: "https://cordis.europa.eu/project/id/101093164" },
    { name: "CIPHER", about: "European research project." },
];
