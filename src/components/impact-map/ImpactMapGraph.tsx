"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import {
  computeImpactLayout,
  type ImpactEdge,
  type ImpactNode,
  type NodePosition,
} from "@/lib/impact-map";

const GRAPH_WIDTH = 860;
const GRAPH_HEIGHT = 540;
const MIN_ZOOM = 0.55;
const MAX_ZOOM = 2.4;

export interface ImpactMapGraphProps {
  nodes: ImpactNode[];
  edges: ImpactEdge[];
  selectedNodeId: string | null;
  onSelectNode: (node: ImpactNode | null) => void;
}

function getNodeRadius(node: ImpactNode): number {
  if (node.kind === "developer") return 28;
  if (node.kind === "repository") {
    return Math.min(
      25,
      16 + Math.floor(Math.log2(node.contributionCount + 1) * 2.5)
    );
  }
  return Math.min(
    21,
    13 + Math.floor(Math.log2(node.interactionCount + 1) * 2)
  );
}

function formatNodeTooltip(node: ImpactNode): string {
  if (node.kind === "developer") {
    return `@${node.login} • ${node.totalContributions} tracked contributions`;
  }
  if (node.kind === "repository") {
    const lang = node.primaryLanguage ? ` • ${node.primaryLanguage.name}` : "";
    return `${node.nameWithOwner} • ${node.contributionCount} contributions • ${node.collaboratorCount} collaborators${lang}`;
  }
  return `@${node.login} • ${node.interactionCount} interactions • ${node.sharedRepoCount} shared repos`;
}

function getEdgeStyle(kind: ImpactEdge["kind"]) {
  if (kind === "developer_repo") {
    return {
      stroke: "var(--accent)",
      dash: undefined,
      baseOpacity: 0.55,
    };
  }
  if (kind === "developer_collaborator") {
    return {
      stroke: "var(--chart-2, #5de39b)",
      dash: "5 4",
      baseOpacity: 0.65,
    };
  }
  return {
    stroke: "var(--chart-3, #ffad5c)",
    dash: "2 3",
    baseOpacity: 0.38,
  };
}

export default function ImpactMapGraph({
  nodes,
  edges,
  selectedNodeId,
  onSelectNode,
}: ImpactMapGraphProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  const defaultPositions = useMemo(
    () => computeImpactLayout(nodes, edges, GRAPH_WIDTH, GRAPH_HEIGHT),
    [nodes, edges]
  );

  const [positions, setPositions] =
    useState<Record<string, NodePosition>>(defaultPositions);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  // Drag state
  const dragRef = useRef<{
    type: "node" | "pan";
    nodeId?: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    setPositions(defaultPositions);
  }, [defaultPositions]);

  const handleResetLayout = useCallback(() => {
    setPositions(defaultPositions);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    onSelectNode(null);
  }, [defaultPositions, onSelectNode]);

  const handleZoomIn = useCallback(() => {
    setZoom((z) => Math.min(MAX_ZOOM, Math.round((z + 0.2) * 100) / 100));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom((z) => Math.max(MIN_ZOOM, Math.round((z - 0.2) * 100) / 100));
  }, []);

  const toGraphDelta = useCallback(
    (dxPixels: number, dyPixels: number) => {
      const svg = svgRef.current;
      if (!svg) return { dx: dxPixels / zoom, dy: dyPixels / zoom };
      const rect = svg.getBoundingClientRect();
      const scaleX = rect.width > 0 ? GRAPH_WIDTH / rect.width : 1;
      const scaleY = rect.height > 0 ? GRAPH_HEIGHT / rect.height : 1;
      return {
        dx: (dxPixels * scaleX) / zoom,
        dy: (dyPixels * scaleY) / zoom,
      };
    },
    [zoom]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      const drag = dragRef.current;
      if (!drag) return;

      const dxPixels = e.clientX - drag.startClientX;
      const dyPixels = e.clientY - drag.startClientY;
      if (Math.hypot(dxPixels, dyPixels) > 3) {
        drag.moved = true;
      }

      if (drag.type === "node" && drag.nodeId) {
        const { dx, dy } = toGraphDelta(dxPixels, dyPixels);
        const nodeId = drag.nodeId;
        setPositions((prev) => ({
          ...prev,
          [nodeId]: {
            x: Math.max(28, Math.min(GRAPH_WIDTH - 28, drag.origX + dx)),
            y: Math.max(28, Math.min(GRAPH_HEIGHT - 28, drag.origY + dy)),
          },
        }));
      } else if (drag.type === "pan") {
        const svg = svgRef.current;
        const rect = svg?.getBoundingClientRect();
        const scaleX = rect && rect.width > 0 ? GRAPH_WIDTH / rect.width : 1;
        const scaleY = rect && rect.height > 0 ? GRAPH_HEIGHT / rect.height : 1;
        setPan({
          x: drag.origX + dxPixels * scaleX,
          y: drag.origY + dyPixels * scaleY,
        });
      }
    },
    [toGraphDelta]
  );

  const handlePointerUp = useCallback(() => {
    dragRef.current = null;
  }, []);

  const handleWheel = useCallback((e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 0.12 : -0.12;
    setZoom((z) =>
      Math.max(
        MIN_ZOOM,
        Math.min(MAX_ZOOM, Math.round((z + factor) * 100) / 100)
      )
    );
  }, []);

  const activeNodeId = hoveredNodeId ?? selectedNodeId;
  const connectedIds = useMemo(() => {
    if (!activeNodeId) return null;
    const ids = new Set<string>([activeNodeId]);
    for (const edge of edges) {
      if (edge.source === activeNodeId) ids.add(edge.target);
      if (edge.target === activeNodeId) ids.add(edge.source);
    }
    return ids;
  }, [activeNodeId, edges]);

  const hoveredNode = useMemo(
    () => nodes.find((n) => n.id === hoveredNodeId) ?? null,
    [nodes, hoveredNodeId]
  );

  return (
    <div
      className="relative overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card-muted)]"
      onKeyDown={(e) => {
        if (e.key === "+" || e.key === "=") {
          e.preventDefault();
          handleZoomIn();
        } else if (e.key === "-") {
          e.preventDefault();
          handleZoomOut();
        } else if (e.key === "0") {
          e.preventDefault();
          handleResetLayout();
        }
      }}
    >
      {/* Top-right Graph Controls */}
      <div className="absolute right-3 top-3 z-10 flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)]/90 p-1 backdrop-blur-sm">
        <button
          type="button"
          onClick={handleZoomIn}
          aria-label="Zoom in"
          title="Zoom in (+)"
          className="rounded p-1.5 text-[var(--card-foreground)] hover:bg-[var(--control)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        >
          <ZoomIn className="h-4 w-4" aria-hidden="true" />
        </button>
        <span className="min-w-[3rem] text-center text-xs font-medium text-[var(--muted-foreground)]">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={handleZoomOut}
          aria-label="Zoom out"
          title="Zoom out (-)"
          className="rounded p-1.5 text-[var(--card-foreground)] hover:bg-[var(--control)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        >
          <ZoomOut className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={handleResetLayout}
          aria-label="Reset graph layout"
          title="Reset layout (0)"
          className="rounded p-1.5 text-[var(--card-foreground)] hover:bg-[var(--control)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-3 rounded-md border border-[var(--border)] bg-[var(--card)]/90 px-2.5 py-1.5 text-[11px] text-[var(--muted-foreground)] backdrop-blur-sm">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-full border-2 border-[var(--accent)] bg-[var(--card)]"
            aria-hidden="true"
          />
          Developer
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]"
            aria-hidden="true"
          />
          Repository
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-2.5 rounded-full bg-[var(--chart-2,#5de39b)]"
            aria-hidden="true"
          />
          Collaborator
        </span>
      </div>

      {/* Hover Tooltip */}
      {hoveredNode ? (
        <div
          role="status"
          className="pointer-events-none absolute left-3 top-3 z-10 max-w-xs rounded-md border border-[var(--border)] bg-[var(--tooltip)] px-3 py-1.5 text-xs text-[var(--tooltip-foreground)] shadow-md"
        >
          {formatNodeTooltip(hoveredNode)}
        </div>
      ) : null}

      <svg
        ref={svgRef}
        viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Open-Source Impact Map network graph"
        className="h-[380px] w-full cursor-grab touch-none select-none active:cursor-grabbing sm:h-[460px] lg:h-[520px]"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onWheel={handleWheel}
        onPointerDown={(e) => {
          if (e.target === svgRef.current) {
            dragRef.current = {
              type: "pan",
              startClientX: e.clientX,
              startClientY: e.clientY,
              origX: pan.x,
              origY: pan.y,
              moved: false,
            };
          }
        }}
      >
        <defs>
          {nodes.map((node) =>
            node.kind !== "repository" ? (
              <clipPath key={`clip-${node.id}`} id={`clip-${node.id}`}>
                <circle cx={0} cy={0} r={getNodeRadius(node) - 3} />
              </clipPath>
            ) : null
          )}
        </defs>

        <g
          transform={`translate(${GRAPH_WIDTH / 2 + pan.x}, ${GRAPH_HEIGHT / 2 + pan.y}) scale(${zoom}) translate(${-GRAPH_WIDTH / 2}, ${-GRAPH_HEIGHT / 2})`}
        >
          {/* Edges */}
          <g>
            {edges.map((edge) => {
              const src = positions[edge.source];
              const tgt = positions[edge.target];
              if (!src || !tgt) return null;

              const style = getEdgeStyle(edge.kind);
              const isHighlighted =
                !activeNodeId ||
                edge.source === activeNodeId ||
                edge.target === activeNodeId;

              const strokeWidth = Math.min(
                4.5,
                1.2 + Math.log2(edge.weight + 1) * 0.85
              );

              return (
                <line
                  key={edge.id}
                  x1={src.x}
                  y1={src.y}
                  x2={tgt.x}
                  y2={tgt.y}
                  stroke={style.stroke}
                  strokeWidth={isHighlighted ? strokeWidth : 1}
                  strokeDasharray={style.dash}
                  strokeOpacity={
                    isHighlighted ? style.baseOpacity + 0.25 : 0.12
                  }
                  className="transition-opacity duration-150"
                />
              );
            })}
          </g>

          {/* Nodes */}
          <g>
            {nodes.map((node) => {
              const pos = positions[node.id];
              if (!pos) return null;
              const r = getNodeRadius(node);
              const isSelected = selectedNodeId === node.id;
              const isDimmed = Boolean(
                connectedIds && !connectedIds.has(node.id)
              );

              return (
                <g
                  key={node.id}
                  transform={`translate(${pos.x}, ${pos.y})`}
                  role="button"
                  tabIndex={0}
                  aria-label={formatNodeTooltip(node)}
                  aria-pressed={isSelected}
                  style={{ opacity: isDimmed ? 0.28 : 1 }}
                  className="cursor-pointer transition-opacity duration-150 focus:outline-none"
                  onPointerEnter={() => setHoveredNodeId(node.id)}
                  onPointerLeave={() =>
                    setHoveredNodeId((curr) => (curr === node.id ? null : curr))
                  }
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragRef.current = {
                      type: "node",
                      nodeId: node.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origX: pos.x,
                      origY: pos.y,
                      moved: false,
                    };
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (dragRef.current?.moved) return;
                    onSelectNode(isSelected ? null : node);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectNode(isSelected ? null : node);
                    }
                  }}
                >
                  {isSelected ? (
                    <circle
                      cx={0}
                      cy={0}
                      r={r + 5}
                      fill="none"
                      stroke="var(--ring)"
                      strokeWidth={2.5}
                    />
                  ) : null}

                  {node.kind === "developer" ? (
                    <>
                      <circle
                        cx={0}
                        cy={0}
                        r={r}
                        fill="var(--card)"
                        stroke="var(--accent)"
                        strokeWidth={3}
                      />
                      <image
                        href={node.avatarUrl}
                        x={-(r - 3)}
                        y={-(r - 3)}
                        width={(r - 3) * 2}
                        height={(r - 3) * 2}
                        clipPath={`url(#clip-${node.id})`}
                      />
                    </>
                  ) : node.kind === "repository" ? (
                    <>
                      <rect
                        x={-r}
                        y={-r}
                        width={r * 2}
                        height={r * 2}
                        rx={7}
                        fill="var(--card)"
                        stroke={node.primaryLanguage?.color ?? "var(--accent)"}
                        strokeWidth={2.2}
                      />
                      <circle
                        cx={0}
                        cy={-2}
                        r={4.5}
                        fill={node.primaryLanguage?.color ?? "var(--accent)"}
                      />
                      <text
                        x={0}
                        y={10}
                        textAnchor="middle"
                        fontSize={9}
                        fontWeight={700}
                        fill="var(--card-foreground)"
                      >
                        {node.contributionCount}
                      </text>
                    </>
                  ) : (
                    <>
                      <circle
                        cx={0}
                        cy={0}
                        r={r}
                        fill="var(--card)"
                        stroke="var(--chart-2, #5de39b)"
                        strokeWidth={2.2}
                      />
                      <image
                        href={node.avatarUrl}
                        x={-(r - 3)}
                        y={-(r - 3)}
                        width={(r - 3) * 2}
                        height={(r - 3) * 2}
                        clipPath={`url(#clip-${node.id})`}
                      />
                    </>
                  )}

                  {/* Label */}
                  <text
                    x={0}
                    y={r + 13}
                    textAnchor="middle"
                    fontSize={node.kind === "developer" ? 11.5 : 10}
                    fontWeight={node.kind === "developer" ? 700 : 500}
                    fill="var(--card-foreground)"
                    className="pointer-events-none select-none"
                  >
                    {node.label.length > 20
                      ? `${node.label.slice(0, 18)}…`
                      : node.label}
                  </text>
                </g>
              );
            })}
          </g>
        </g>
      </svg>
    </div>
  );
}
