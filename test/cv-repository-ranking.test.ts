import { describe, expect, it } from "vitest";
import { analyzeRepository } from "@/lib/cv/cv-classifier";
import { rankRepositoriesForRole } from "@/lib/cv/cv-repository-ranking";
import type { RepositoryAnalysis } from "@/types/cv-types";

function repository(
  name: string,
  languages: string[],
  topics: string[] = []
): RepositoryAnalysis {
  return analyzeRepository({
    name,
    nameWithOwner: `octocat/${name}`,
    url: `https://github.com/octocat/${name}`,
    description: null,
    languages,
    topics,
    stargazerCount: 0,
    forkCount: 0,
    isForked: false,
    pullRequests: [],
    commits: [],
  });
}

const react = repository("web-dashboard", ["TypeScript"], ["react"]);
const vue = repository("admin-panel", ["TypeScript"], ["vue"]);
const goApi = repository("go-api", ["Go"]);
const warehouse = repository("warehouse-transforms", ["SQL"], ["dbt", "etl"]);
const ingestion = repository("ingestion", ["Python"], ["data-pipeline"]);
const dashboards = repository("business-dashboards", ["SQL"], ["dashboard"]);
const notebook = repository("analysis-notebook", ["Python"], ["pandas"]);
const operator = repository("cluster-operator", ["Go"], ["kubernetes"]);
const operatorWithAlias = repository("cluster-controller", ["Go"], ["k8s"]);
const terraform = repository("cloud-infra", ["HCL"], ["terraform"]);
const reactWithAlias = repository(
  "site-dashboard",
  ["TypeScript"],
  ["reactjs"]
);
const node = repository("node-service", ["JavaScript"], ["nodejs"]);
const nodeServer = repository("node-server", ["TypeScript"], ["node.js"]);
const java = repository("java-batch", ["Java"]);
const javascript = repository("web-tool", ["JavaScript"]);
const reactNative = repository("mobile-app", ["TypeScript"], ["react-native"]);
const reactiveStreams = repository("streams", ["Java"], ["reactive-streams"]);
const c = repository("c-library", ["C"]);
const cpp = repository("cpp-library", ["C++"]);
const csharp = repository("csharp-library", ["C#"]);
const platform = repository("platform-example", ["Python"], ["platform"]);

function orderedNames(
  repositories: readonly RepositoryAnalysis[],
  role: string
) {
  return rankRepositoriesForRole(repositories, role).map(({ name }) => name);
}

describe("rankRepositoriesForRole", () => {
  it.each([
    {
      role: "Kubernetes Platform Engineer",
      input: [goApi, operator],
      expected: [operator, goApi],
    },
    {
      role: "Senior\\(K8s)\\ Developer",
      input: [goApi, operator],
      expected: [operator, goApi],
    },
    {
      role: "React Frontend Developer",
      input: [goApi, vue, react],
      expected: [react, vue, goApi],
    },
    {
      role: "Data Engineer",
      input: [notebook, dashboards, warehouse],
      expected: [warehouse, notebook, dashboards],
    },
    {
      role: "Data Engineer",
      input: [notebook, dashboards, ingestion],
      expected: [ingestion, notebook, dashboards],
    },
    {
      role: "reAcT.JS — Front-End Developer",
      input: [goApi, vue, react],
      expected: [react, vue, goApi],
    },
    {
      role: "ReactJS Developer",
      input: [goApi, react],
      expected: [react, goApi],
    },
    {
      role: "React Developer",
      input: [goApi, reactWithAlias],
      expected: [reactWithAlias, goApi],
    },
    {
      role: "Senior K8S / Platform Engineer",
      input: [goApi, operator],
      expected: [operator, goApi],
    },
    {
      role: "Kubernetes Engineer",
      input: [goApi, operatorWithAlias],
      expected: [operatorWithAlias, goApi],
    },
    {
      role: "Node.js Backend Developer",
      input: [javascript, node],
      expected: [node, javascript],
    },
    {
      role: "NodeJS Backend Developer",
      input: [javascript, nodeServer],
      expected: [nodeServer, javascript],
    },
    {
      role: "Java Backend Developer",
      input: [javascript, java],
      expected: [java, javascript],
    },
    {
      role: "JavaScript Developer",
      input: [java, javascript],
      expected: [javascript, java],
    },
    {
      role: "React Developer",
      input: [reactiveStreams, reactNative, react],
      expected: [react, reactiveStreams, reactNative],
    },
    {
      role: "React Native Developer",
      input: [react, reactNative],
      expected: [reactNative, react],
    },
    {
      role: "C Developer",
      input: [cpp, csharp, c],
      expected: [c, cpp, csharp],
    },
    {
      role: "C++ Developer",
      input: [c, csharp, cpp],
      expected: [cpp, c, csharp],
    },
    {
      role: "C# Developer",
      input: [c, cpp, csharp],
      expected: [csharp, c, cpp],
    },
    {
      role: "Senior Platform Specialist",
      input: [goApi, operator, react, platform],
      expected: [goApi, operator, react, platform],
    },
  ])(
    "ranks structured evidence for $role ($expected.0.name first)",
    ({ role, input, expected }) => {
      expect(orderedNames(input, role)).toEqual(
        expected.map(({ name }) => name)
      );
    }
  );

  it.each([
    ["Kubernetes Platform Engineer", "kubernetes-operator", "aws-operator"],
    ["Kubernetes Platform Engineer", "kubernetes-cluster", "terraform-cluster"],
    ["Kubernetes Platform Engineer", "k8s-operator", "terraform-operator"],
    ["Senior React Developer", "react-dashboard", "react-native-dashboard"],
    ["Senior React Developer", "react-dashboard", "reactive-streams-dashboard"],
    ["React Native Developer", "react-native-dashboard", "react-dashboard"],
    ["Node.js Developer", "nodejs-api", "nestjs-api"],
    ["Java Developer", "java-api", "javascript-api"],
    ["JavaScript Developer", "javascript-api", "java-api"],
    ["C Developer", "c-api", "c++-api"],
    ["C++ Developer", "c++-api", "c#-api"],
    ["C# Developer", "c#-api", "c-api"],
  ])("ranks %s using %s ahead of %s", (role, matching, unrelated) => {
    const matchingRepo = repository("matching", [], [matching]);
    const unrelatedRepo = repository("unrelated", [], [unrelated]);

    expect(orderedNames([goApi, unrelatedRepo, matchingRepo], role)).toEqual([
      matchingRepo.name,
      goApi.name,
      unrelatedRepo.name,
    ]);
  });

  it("counts aliases for the same requested technology once", () => {
    const both = repository(
      "cluster-infra",
      ["HCL"],
      ["kubernetes", "terraform"]
    );
    const duplicateLabels = repository(
      "cluster-tools",
      ["Go"],
      ["kubernetes", "k8s", "k8s-operator"]
    );

    expect(
      orderedNames(
        [terraform, duplicateLabels, both, goApi],
        "Kubernetes (K8s) Terraform Engineer"
      )
    ).toEqual([both.name, terraform.name, duplicateLabels.name, goApi.name]);
  });

  it("preserves original order for ties and unmatched repos without mutating frozen inputs", () => {
    const first = Object.freeze({ ...operatorWithAlias, totalAdditions: 1 });
    const second = Object.freeze({ ...operator, totalAdditions: 10_000 });
    Object.freeze(first.topics);
    const input = Object.freeze([goApi, first, react, second]);
    const ranked = rankRepositoriesForRole(input, "Kubernetes Engineer");

    expect(ranked).not.toBe(input);
    expect(ranked).toEqual([first, second, goApi, react]);
    expect(ranked[0]).toBe(first);
    expect(ranked[1]).toBe(second);
    expect(input).toEqual([goApi, first, react, second]);
  });

  it.each([
    "Machine Learning Engineer",
    "Frontend Developer",
    "Backend Developer",
    "Full Stack Developer",
    "DevOps Engineer",
    "Data Analyst",
    "Mobile Developer",
    "Security Engineer",
  ])("keeps the legacy ordering for %s", (role) => {
    const missing = { ...react, relevanceByRole: {} };
    const tieFirst = { ...goApi, relevanceByRole: { [role]: 20 } };
    const zero = { ...vue, relevanceByRole: { [role]: 0 } };
    const tieSecond = { ...operator, relevanceByRole: { [role]: 20 } };
    const highest = { ...notebook, relevanceByRole: { [role]: 80 } };

    expect(
      orderedNames([missing, tieFirst, zero, tieSecond, highest], role)
    ).toEqual([
      highest.name,
      tieFirst.name,
      tieSecond.name,
      missing.name,
      zero.name,
    ]);
  });

  it("recognizes a whole normalized preset title without matching part of a custom title", () => {
    const presetWinner = {
      ...vue,
      relevanceByRole: { "Frontend Developer": 80 },
    };
    const customWinner = {
      ...react,
      relevanceByRole: { "Frontend Developer": 10 },
    };
    const input = [presetWinner, customWinner];

    expect(orderedNames(input, "FRONTEND, developer!")).toEqual([
      presetWinner.name,
      customWinner.name,
    ]);
    expect(orderedNames(input, "React Frontend Developer")).toEqual([
      customWinner.name,
      presetWinner.name,
    ]);
  });

  it.each([
    {
      role: "AI Engineer",
      match: repository("llm-trainer", ["Python"], ["pytorch", "huggingface"]),
      other: repository("landing-page", ["CSS", "HTML"]),
    },
    {
      role: "Backend Engineer",
      match: repository("service-api", ["Python"], ["fastapi"]),
      other: repository("styles", ["CSS"]),
    },
    {
      role: "Site Reliability Engineer",
      match: terraform,
      other: javascript,
    },
    {
      role: "AppSec Engineer",
      match: repository("auth-gateway", ["TypeScript"], ["oauth", "jwt"]),
      other: goApi,
    },
    {
      role: "Mobile Engineer",
      match: repository("wallet-app", ["Kotlin"], ["flutter"]),
      other: goApi,
    },
    {
      role: "Embedded Systems Engineer",
      match: repository("rtos-driver", ["Rust"]),
      other: react,
    },
  ])(
    "ranks domain evidence for custom role $role ($match.name first)",
    ({ role, match, other }) => {
      expect(orderedNames([other, match], role)).toEqual([
        match.name,
        other.name,
      ]);
    }
  );

  it("matches Golang, Next.js, TailwindCSS, and HuggingFace aliases cleanly", () => {
    const nextTailwind = repository(
      "ui-portal",
      ["TypeScript"],
      ["nextjs", "tailwindcss"]
    );
    const hfTrainer = repository("vision-llm", ["Python"], ["huggingface"]);

    expect(orderedNames([react, goApi], "Golang Developer")).toEqual([
      goApi.name,
      react.name,
    ]);
    expect(
      orderedNames([goApi, nextTailwind], "Next.js Tailwind Engineer")
    ).toEqual([nextTailwind.name, goApi.name]);
    expect(
      orderedNames([goApi, hfTrainer], "Hugging Face LLM Engineer")
    ).toEqual([hfTrainer.name, goApi.name]);
  });

  it("uses detectedDomains when repo topics omit explicit domain technologies", () => {
    const inferredMl: RepositoryAnalysis = {
      ...repository("finetune-service", ["Python"]),
      detectedDomains: ["AI_ML"],
    };

    expect(orderedNames([goApi, inferredMl], "ML Engineer")).toEqual([
      inferredMl.name,
      goApi.name,
    ]);
  });
});
