import { describe, it, expect } from "vitest";
import { Engine, Format, Graphviz } from "@hpcc-js/wasm-graphviz";
import { expectReadmeVersion } from "../../util/tests/readme-version.ts";
import { badDot, dot } from "./dot001.js";
import { ortho } from "./dot002.js";
import { dotMemory } from "./dot003.js";

const formats: Format[] = ["svg", "svg_inline", "dot", "json", "dot_json", "xdot_json", "plain", "plain-ext", "canon"];
const engines: Engine[] = ["circo", "dot", "fdp", "sfdp", "neato", "osage", "patchwork", "twopi", "nop", "nop2"];

describe("all combos", () => {

    it("layout optionals", async function () {
        const graphviz = await Graphviz.load();
        const result = graphviz.layout(dot);
        expect(result).to.be.a("string");
        expect(result).to.not.be.empty;
    });

    for (const engine of engines) {
        for (const format of formats) {
            it(`${engine}-${format}`, async function () {
                const graphviz = await Graphviz.load();
                const result = graphviz.layout(dot, format, engine);
                expect(result).to.be.a("string");
                expect(result).to.not.be.empty;
            });
        }
    }
});

describe("graphviz", function () {

    it("unload resets singleton and is idempotent", async function () {
        Graphviz.unload();

        const graphviza = await Graphviz.load();
        expect(await Graphviz.load()).to.equal(graphviza);

        Graphviz.unload();

        const graphvizb = await Graphviz.load();
        expect(graphvizb).to.not.equal(graphviza);
        expect(await Graphviz.load()).to.equal(graphvizb);

        Graphviz.unload();
        Graphviz.unload();
    });

    it("dispose unloads the current instance and supports using", async function () {
        Graphviz.unload();

        let disposed: Graphviz;
        {
            using graphviz = await Graphviz.load();
            disposed = graphviz;
            expect(graphviz.layout("digraph G { a -> b }", "svg")).to.contain("<svg");
        }
        const reloaded = await Graphviz.load();
        expect(reloaded).to.not.equal(disposed);

        disposed.dispose();
        expect(await Graphviz.load()).to.equal(reloaded);

        reloaded[Symbol.dispose]();
        expect(await Graphviz.load()).to.not.equal(reloaded);
        Graphviz.unload();
    });

    it("version", async function () {
        let graphviz = await Graphviz.load();
        let v = graphviz.version();
        expect(v).to.be.a.string;
        expectReadmeVersion("graphviz", v);
        console.log("graphviz version: " + v);
        Graphviz.unload();

        graphviz = await Graphviz.load();
        v = graphviz.version();
        expect(v).to.be.a.string;
        expect(v).to.not.be.empty;
        Graphviz.unload();
    });

    it("circo", async function () {
        const graphviz = await Graphviz.load();
        let svg = graphviz.circo(dot);
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.circo(dot, "svg");
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.circo(dot, "svg", {});
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
    });

    it("dot", async function () {
        const graphviz = await Graphviz.load();
        let svg = graphviz.dot(dot);
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.dot(dot, "svg");
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.dot(dot, "svg", {});
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
    });

    it("blank-dot", async function () {
        const graphviz = await Graphviz.load();
        const svg = graphviz.dot("", "svg");
        expect(svg).to.be.a("string");
        expect(svg).to.be.empty;
    });

    it("fdp", async function () {
        const graphviz = await Graphviz.load();
        let svg = graphviz.fdp(dot);
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.fdp(dot, "svg");
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.fdp(dot, "svg", {});
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
    });

    it("sfdp", async function () {
        const graphviz = await Graphviz.load();
        let svg = graphviz.sfdp(dot);
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.sfdp(dot, "svg");
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.sfdp(dot, "svg", {});
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
    });

    it("sfdp applies prism overlap removal (GH-446)", async function () {
        const n = 400;
        let edges = "";
        for (let i = 0; i < n; i++) {
            edges += `${i} -> ${(i * 7 + 1) % n}; ${i} -> ${(i * 3 + 2) % n};\n`;
        }

        const svgDimensions = async (overlap: string): Promise<string> => {
            Graphviz.unload();
            try {
                const graphviz = await Graphviz.load();
                const svg = graphviz.sfdp(`digraph { overlap=${overlap};\n${edges}}`);
                const match = svg.match(/<svg[^>]*\bwidth="(\S+)"\s+height="(\S+)"/);
                if (!match) {
                    throw new Error(`Could not read SVG dimensions for overlap=${overlap}`);
                }
                return `${match[1]} ${match[2]}`;
            } finally {
                Graphviz.unload();
            }
        };

        const prismDimensions = await svgDimensions("prism");
        const falseDimensions = await svgDimensions("false");
        const voronoiDimensions = await svgDimensions("voronoi");

        expect(falseDimensions).to.equal(prismDimensions);
        expect(prismDimensions).to.not.equal(voronoiDimensions);
    });

    it("neato", async function () {
        const graphviz = await Graphviz.load();
        let svg = graphviz.neato(dot);
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.neato(dot, "svg");
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.neato(dot, "svg", {});
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
    });

    it("osage", async function () {
        const graphviz = await Graphviz.load();
        let svg = graphviz.osage(dot);
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.osage(dot, "svg");
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.osage(dot, "svg", {});
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
    });

    it("patchwork", async function () {
        const graphviz = await Graphviz.load();
        let svg = graphviz.patchwork(dot);
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.patchwork(dot, "svg");
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.patchwork(dot, "svg", {});
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
    });

    it("twopi", async function () {
        const graphviz = await Graphviz.load();
        let svg = graphviz.twopi(dot);
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.twopi(dot, "svg");
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        svg = graphviz.twopi(dot, "svg", {});
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
    });

    it("images", async function () {
        const graphviz = await Graphviz.load();
        const svg = graphviz.layout('digraph { a[image="./resources/hpcc-logo.png"]; }', "svg", "dot", { images: [{ path: "./resources/hpcc-logo.png", width: "272px", height: "92px" }] });
        expect(svg).to.be.a("string");
        expect(svg).to.contain('<image xlink:href="./resources/hpcc-logo.png" width="204px" height="69px" preserveAspectRatio="xMinYMin meet"');

    });

    it("html table label", async function () {
        const graphviz = await Graphviz.load();
        const tableDot = `\
digraph {
    node [shape=plain];
    a [label=<
        <TABLE BORDER="1" CELLBORDER="1" CELLSPACING="0">
            <TR><TD><B>Name</B></TD><TD>Value</TD></TR>
            <TR><TD>foo</TD><TD>42</TD></TR>
        </TABLE>
    >];
}`;
        const svg = graphviz.dot(tableDot, "svg");
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        expect(svg).to.contain("Name");
        expect(svg).to.contain("Value");
        expect(svg).to.contain("foo");
        expect(svg).to.contain("42");
    });

    it("ortho", async function () {
        const graphviz = await Graphviz.load();
        const svg = graphviz.dot(ortho, "svg");
        expect(svg).to.be.not.empty;
    });

    it("renders a 100-node graph with rankdir and nslimit (GH-445)", async function () {
        const graphviz = await Graphviz.load();
        const n = 100;
        let largeDot = "digraph { rankdir=LR; nslimit=1;";
        for (let i = 0; i < n; i++) {
            largeDot += `${i}->${(i * 7 + 1) % n}[label=0];${i}->${(i * 3 + 2) % n}[label=1];`;
        }
        largeDot += "}";

        const result = graphviz.dot(largeDot, "json");
        expect(result).to.be.a("string");
        expect(result).to.not.be.empty;
    });

    it("memory access out of bounds", async function () {

        for (let i = 0; i < 20; ++i) {
            const graphviz = await Graphviz.load();
            try {
                const svg = graphviz.dot(dotMemory, "json");
                expect(svg).to.be.not.empty;
            } catch (e: any) {
                console.log(`Failed at i:  ${i} - ${e.message}`);
                expect(false, e.message).to.be.true;
                break;
            }
            Graphviz.unload();
        }
    });

    it("repeated layout with self-loop (GH-389)", async function () {
        const g = await Graphviz.load();
        const a = await Graphviz.load();
        expect(g).to.equal(a); // load() is memoized (same instance)

        const selfLoopDot = `digraph "Sales Decline Analysis" {
  rankdir="BT";
  label="\\nSales Decline Analysis";
  ude1 [shape=box,color=red,height=0.95,fontsize=13,fixedsize=true,fontname="DM Sans",label="Sales revenue\\ndeclining",width=1.57];
  ude2 [shape=box,color=red,height=1.17,fixedsize=true,fontsize=13,fontname="DM Sans",label="Customer\\ncomplaints\\nincreasing",width=1.27];
  ie1  [shape=box,color=blue,height=1.17,fixedsize=true,fontsize=13,fontname="DM Sans",label="Customers\\nswitching to\\ncompetitors",width=1.47];
  and1 [width=0.44,fixedsize=true,height=0.44,color=black,label="Change Me"];
  ie1 -> and1 [id="100007"]; and1 -> ie1 [id="100008"];
  ie1 -> ude2 [id="100009"]; ie1 -> ude1 [id="100011"];
}`;

        const results: (number | string)[] = [];
        for (let i = 0; i < 6; i++) {
            try {
                results.push(g.layout(selfLoopDot, "json", "dot").length);
            } catch (e: any) {
                results.push("ERR#" + i + ": " + e.message);
                break;
            }
        }
        expect(results).to.have.length(6);
        for (const r of results) {
            expect(r).to.be.a("number");
        }
    });

    it("nop", async function () {
        const graphviz = await Graphviz.load();
        const dot = "digraph { a -> b; c->d; }";
        const prettyDot = graphviz.nop(dot);
        expect(prettyDot).to.be.not.empty;
        expect(prettyDot).to.not.equal(dot);

        //  Do layout to "syntax check"  ---
        const out1 = graphviz.dot(dot, "plain");
        expect(out1).to.not.be.empty;
        const out2 = graphviz.dot(prettyDot, "plain");
        expect(out2).to.not.be.empty;
        expect(out1).to.equal(out2);
    });

    it("nop2", async function () {
        const graphviz = await Graphviz.load();
        const dot = "digraph { a -> b; c->d; }";
        const prettyDot = graphviz.nop2(dot);
        expect(prettyDot).to.be.not.empty;
        expect(prettyDot).to.not.equal(dot);

        //  Do layout to "syntax check"  ---
        const out1 = graphviz.dot(dot, "plain");
        expect(out1).to.not.be.empty;
        const out2 = graphviz.dot(prettyDot, "plain");
        expect(out2).to.not.be.empty;
        expect(out1).to.equal(out2);
    });
});

describe("bad dot", function () {
    it("blank", async function () {
        const graphviz = await Graphviz.load();
        try {
            const svg = graphviz.dot("", "svg");
            expect(svg).to.be.empty;
            throw new Error("expected");
        } catch (e: any) {
            expect(typeof e.message).to.equal("string");
            expect(e.message).to.contain("expected");
        }
    });

    it("syntax error", async function () {
        const graphviz = await Graphviz.load();
        try {
            const xxx = graphviz.dot(badDot, "svg");
            expect(true, xxx).to.be.false;
        } catch (e: any) {
            expect(typeof e.message).to.equal("string");
            expect(e.message).to.contain("syntax error in line");
        }
        const svg = graphviz.dot(dot, "svg");
        expect(svg).to.be.a("string");
        expect(svg).to.not.be.empty;
        try {
            graphviz.dot(badDot, "svg");
            expect(true).to.be.false;
        } catch (e: any) {
            expect(typeof e.message).to.equal("string");
            expect(e.message).to.contain("syntax error in line");
        }
    });
});

describe("options", function () {

    it("create", async function () {
        const graphviz = await Graphviz.load();
        expect(graphviz).to.exist;
    });

    it("nop", async function () {
        const graphviz = await Graphviz.load();
        const plain1 = graphviz.dot(dot, "plain");
        const plain2 = graphviz.dot(dot, "plain", { nop: 0 });
        const plain3 = graphviz.dot(dot, "plain", { nop: 1 });
        const plain4 = graphviz.dot(dot, "plain", { nop: 2 });
        expect(plain1).to.equal(plain2);
        expect(plain1).to.equal(plain3);
        expect(plain1).to.equal(plain4);
    });

    it("yInvert", async function () {
        const graphviz = await Graphviz.load();
        const plain1 = graphviz.dot(dot, "plain");
        const plain2 = graphviz.dot(dot, "plain", { yInvert: false });
        const plain3 = graphviz.dot(dot, "plain", { yInvert: true });
        const plain4 = graphviz.dot(dot, "plain", { yInvert: false });
        const plain5 = graphviz.dot(dot, "plain", { yInvert: true });
        expect(plain1).to.equal(plain2);
        expect(plain1).to.not.equal(plain3);
        expect(plain1).to.equal(plain4);
        expect(plain1).to.not.equal(plain5);
    });
});

const stripWhitespaces = (str: string) => str.replace(/[\r\n\t\s]+/g, "");

describe("acyclic", function () {
    it("simple", async function () {
        Graphviz.unload();
        const graphviz = await Graphviz.load();
        const acyclicDot = `\
digraph {
    a -> b;
    b -> c;
    c -> d;
    d -> a;
    d -> e;
    e -> d;
}`;
        let retVal = graphviz.acyclic(acyclicDot);
        expect(retVal.acyclic).to.equal(true);
        expect(retVal.num_rev).to.equal(2);
        expect(retVal.outFile).to.be.empty;
        retVal = graphviz.acyclic(acyclicDot, true);
        expect(retVal.acyclic).to.equal(true);
        expect(retVal.num_rev).to.equal(2);
        expect(retVal.outFile).to.not.be.empty;
        retVal = graphviz.acyclic(acyclicDot, true, true);
        expect(retVal.acyclic).to.equal(true);
        expect(retVal.num_rev).to.equal(2);
        expect(retVal.outFile).to.not.be.empty;
        const notAcyclicDot = `\
digraph {
    a -> b;
    b -> c;
    c -> d;
    d -> e;
}`;
        retVal = graphviz.acyclic(notAcyclicDot);
        expect(retVal.acyclic).to.equal(false);
        expect(retVal.num_rev).to.equal(0);
        expect(retVal.outFile).to.be.empty;
        retVal = graphviz.acyclic(notAcyclicDot, true);
        expect(retVal.acyclic).to.equal(false);
        expect(retVal.num_rev).to.equal(0);
        expect(retVal.outFile).to.not.be.empty;
        retVal = graphviz.acyclic(notAcyclicDot, true, true);
        expect(retVal.acyclic).to.equal(false);
        expect(retVal.num_rev).to.equal(0);
        expect(retVal.outFile).to.not.be.empty;
    });

    it("empty", async function () {
        const graphviz = await Graphviz.load();
        const retVal = graphviz.acyclic("");
        expect(retVal.acyclic).to.equal(false);
        expect(retVal.num_rev).to.equal(0);
        expect(retVal.outFile).to.be.empty;
    });

    it("syntax error", async function () {
        const graphviz = await Graphviz.load();
        try {
            graphviz.acyclic(badDot);
            expect(true).to.be.false;
        } catch (e: any) {
            expect(typeof e.message).to.equal("string");
            expect(e.message).to.contain("syntax error in line");
        }
    });
});

describe("tred", function () {
    it("simple", async function () {
        Graphviz.unload();
        const graphviz = await Graphviz.load();
        const dot = `\
digraph {node[label="\\N"];
    a -> b;
    b -> c;
    c -> d;
    d -> e;
}`;

        let retVal = graphviz.tred(dot);
        expect(stripWhitespaces(retVal.out)).to.equal(stripWhitespaces(dot));
        expect(retVal.err).to.equal("");
        retVal = graphviz.tred(dot, true);
        expect(stripWhitespaces(retVal.out)).to.equal(stripWhitespaces(dot));
        expect(retVal.err).to.not.be.empty;
        retVal = graphviz.tred(dot, true, true);
        expect(stripWhitespaces(retVal.out)).to.equal(stripWhitespaces(dot));
        expect(retVal.err).to.not.be.empty;
        const acyclicDot = `\
digraph {
    a -> b;
    b -> c;
    c -> d;
    d -> a;
    d -> e;
    e -> d;
}`;
        retVal = graphviz.tred(acyclicDot);
        expect(stripWhitespaces(retVal.out)).to.not.equal(stripWhitespaces(dot));
        expect(retVal.err).to.not.be.empty;
        retVal = graphviz.tred(acyclicDot, true);
        expect(stripWhitespaces(retVal.out)).to.not.equal(stripWhitespaces(dot));
        expect(retVal.err).to.not.be.empty;
        retVal = graphviz.tred(acyclicDot, true, true);
        expect(stripWhitespaces(retVal.out)).to.not.equal(stripWhitespaces(dot));
        expect(retVal.err).to.not.be.empty;
    });

    it("empty", async function () {
        const graphviz = await Graphviz.load();
        const { out, err } = graphviz.tred("");
        expect(out).to.equal("");
        expect(err).to.equal("");
    });

    it("syntax error", async function () {
        const graphviz = await Graphviz.load();
        try {
            graphviz.tred(badDot);
            expect(true).to.be.false;
        } catch (e: any) {
            expect(typeof e.message).to.equal("string");
            expect(e.message).to.contain("syntax error in line");
        }
    });
});

describe("unflatten", function () {
    it("simple", async function () {
        Graphviz.unload();
        const graphviz = await Graphviz.load();
        const dot = `\
graph {node[label="\\N"];
    a -- 1;
    a -- 2;
    a -- 3;
    a -- 4;
    b;
    c;
    d;
    e;
}`;
        let after = graphviz.unflatten(dot, 2, false, 1);
        expect(stripWhitespaces(after)).to.equal(stripWhitespaces(`\
graph {node[label="\\N"];
    a -- 1	[minlen=1];
    a -- 2	[minlen=2];
    a -- 3	[minlen=1];
    a -- 4	[minlen=2];
    b -- c	[style=invis];
    d -- e	[style=invis];
}`));
        after = graphviz.unflatten(dot, 2, true, 1);
        expect(stripWhitespaces(after)).to.equal(stripWhitespaces(`\
graph {node[label="\\N"];
    a -- 1  [minlen=1];
    a -- 2  [minlen=2];
    a -- 3  [minlen=1];
    a -- 4  [minlen=2];
    b -- c  [style=invis];
    d -- e  [style=invis];
}`));
    });

    it("empty", async function () {
        const graphviz = await Graphviz.load();
        const after = graphviz.unflatten("", 2, false, 1);
        expect(after).to.equal("");
    });

    it("syntax error", async function () {
        const graphviz = await Graphviz.load();
        try {
            const xxx = graphviz.unflatten(badDot);
            expect(true, xxx).to.be.false;
        } catch (e: any) {
            expect(typeof e.message).to.equal("string");
            expect(e.message).to.contain("syntax error in line");
        }
    });


});
