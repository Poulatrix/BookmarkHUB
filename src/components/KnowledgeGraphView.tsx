import React, { useRef, useEffect, useState, useMemo, useCallback } from "react";
import * as d3Force from "d3-force";
import {
  ExternalLink,
  Star,
  Edit2,
  Copy,
  Check,
  Trash2,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Sparkles,
  Globe,
  Sliders,
  X,
  Layers,
  Share2,
  Camera,
  Eye,
} from "lucide-react";
import { Bookmark } from "../types";
import { cosineSimilarity } from "../lib/vectorUtils";
import { updateBookmarkInFirestore, deleteBookmarkFromFirestore } from "../lib/bookmarkService";
import { useTheme } from "../context/ThemeContext";

interface KnowledgeGraphViewProps {
  bookmarks: Bookmark[];
  allBookmarks: Bookmark[];
  onEdit: (bookmark: Bookmark) => void;
  onDelete?: (bookmark: Bookmark) => void;
  onPreview?: (bookmark: Bookmark) => void;
  onTagClick?: (tag: string) => void;
  selectedCategory?: string;
  onSelectCategory?: (category: string) => void;
}

export type NodeType = "bookmark" | "category" | "tag";

export interface GraphNode extends d3Force.SimulationNodeDatum {
  id: string;
  type: NodeType;
  label: string;
  category?: string;
  bookmark?: Bookmark;
  tag?: string;
  radius: number;
  color: string;
  connectionsCount: number;
}

export type EdgeType = "semantic" | "tag" | "domain" | "category_hub";

export interface GraphLink extends d3Force.SimulationLinkDatum<GraphNode> {
  id: string;
  source: string | GraphNode;
  target: string | GraphNode;
  type: EdgeType;
  weight: number;
  label?: string;
}

const CATEGORY_COLORS: Record<string, string> = {
  "IA & Machine Learning": "#ff7a1a",
  "Intelligence Artificielle": "#ff7a1a",
  "IA & Data": "#ff7a1a",
  "Tech & Dév": "#15803d",
  "Développement Web": "#15803d",
  "Développement": "#15803d",
  "Design & UI/UX": "#d97706",
  "Design & UX": "#d97706",
  "Design": "#d97706",
  "Productivité": "#0d9488",
  "Productivité & Outils": "#0d9488",
  "Outils & Utilitaires": "#0d9488",
  "Actualités & Médias": "#ca8a04",
  "Réseaux Sociaux": "#e11d48",
  "Général": "#7a8494",
  "Finance & Business": "#ea580c",
  "Business & Finance": "#ea580c",
  "Science & Recherche": "#65a30d",
  "Sciences & Éducation": "#65a30d",
};

function getCategoryColor(categoryName?: string): string {
  if (!categoryName) return "#7a8494";
  if (CATEGORY_COLORS[categoryName]) return CATEGORY_COLORS[categoryName];
  const rootName = categoryName.split(" / ")[0]?.trim() || categoryName;
  if (CATEGORY_COLORS[rootName]) return CATEGORY_COLORS[rootName];

  const fallbackColors = [
    "#ff7a1a",
    "#15803d",
    "#0d9488",
    "#d97706",
    "#65a30d",
    "#e11d48",
    "#ca8a04",
    "#ea580c",
    "#4d7c0f",
    "#b45309",
  ];
  let hash = 0;
  for (let i = 0; i < rootName.length; i++) {
    hash = rootName.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % fallbackColors.length;
  return fallbackColors[index];
}

export function KnowledgeGraphView({
  bookmarks,
  onEdit,
  onDelete,
  onPreview,
  onTagClick,
  selectedCategory,
  onSelectCategory,
}: KnowledgeGraphViewProps) {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [showSemanticLinks, setShowSemanticLinks] = useState(true);
  const [showTagLinks, setShowTagLinks] = useState(true);
  const [showDomainLinks, setShowDomainLinks] = useState(true);
  const [showCategoryHubs, setShowCategoryHubs] = useState(true);
  const [clusterByCategory, setClusterByCategory] = useState(true);
  const [semanticThreshold, setSemanticThreshold] = useState(0.48);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showSettingsDrawer, setShowSettingsDrawer] = useState(false);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const transformRef = useRef<{ x: number; y: number; k: number }>({ x: 0, y: 0, k: 1 });
  const [zoomLevel, setZoomLevel] = useState(1);

  const isDraggingRef = useRef(false);
  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const draggedNodeRef = useRef<GraphNode | null>(null);
  const simulationRef = useRef<d3Force.Simulation<GraphNode, GraphLink> | null>(null);

  const { nodes, links, categoryMap } = useMemo(() => {
    const rawNodes: GraphNode[] = [];
    const rawLinks: GraphLink[] = [];
    const linkSet = new Set<string>();

    const addLink = (
      sourceId: string,
      targetId: string,
      type: EdgeType,
      weight: number,
      label?: string
    ) => {
      if (sourceId === targetId) return;
      const key1 = `${sourceId}__${targetId}`;
      const key2 = `${targetId}__${sourceId}`;
      if (linkSet.has(key1) || linkSet.has(key2)) return;
      linkSet.add(key1);
      rawLinks.push({
        id: `${key1}_${type}`,
        source: sourceId,
        target: targetId,
        type,
        weight,
        label,
      });
    };

    const catMap = new Map<string, Bookmark[]>();
    for (const bm of bookmarks) {
      const cat = bm.categoryName || "Général";
      if (!catMap.has(cat)) catMap.set(cat, []);
      catMap.get(cat)!.push(bm);
    }

    if (showCategoryHubs) {
      catMap.forEach((catBookmarks, catName) => {
        const catColor = getCategoryColor(catName);
        rawNodes.push({
          id: `cat_${catName}`,
          type: "category",
          label: catName,
          category: catName,
          color: catColor,
          radius: Math.min(32, 18 + Math.sqrt(catBookmarks.length) * 3.5),
          connectionsCount: catBookmarks.length,
        });
      });
    }

    const domainMap = new Map<string, string[]>();
    const tagToBmMap = new Map<string, string[]>();

    bookmarks.forEach((bm) => {
      const catColor = getCategoryColor(bm.categoryName);
      let domain = "";
      try {
        domain = new URL(bm.url).hostname.replace(/^www\./, "");
      } catch {
        domain = "";
      }

      if (domain) {
        if (!domainMap.has(domain)) domainMap.set(domain, []);
        domainMap.get(domain)!.push(bm.id);
      }

      if (bm.tags && Array.isArray(bm.tags)) {
        bm.tags.forEach((t) => {
          const norm = t.trim().toLowerCase();
          if (norm) {
            if (!tagToBmMap.has(norm)) tagToBmMap.set(norm, []);
            tagToBmMap.get(norm)!.push(bm.id);
          }
        });
      }

      rawNodes.push({
        id: bm.id,
        type: "bookmark",
        label: bm.title || domain || "Lien",
        category: bm.categoryName || "Général",
        bookmark: bm,
        color: catColor,
        radius: bm.favorite ? 16 : 13,
        connectionsCount: 0,
      });

      if (showCategoryHubs && bm.categoryName) {
        addLink(
          `cat_${bm.categoryName}`,
          bm.id,
          "category_hub",
          0.8,
          `Appartient à ${bm.categoryName}`
        );
      }
    });

    if (showSemanticLinks) {
      const len = bookmarks.length;
      for (let i = 0; i < len; i++) {
        const bmA = bookmarks[i];
        if (!bmA.embedding || bmA.embedding.length === 0) continue;

        for (let j = i + 1; j < len; j++) {
          const bmB = bookmarks[j];
          if (!bmB.embedding || bmB.embedding.length === 0) continue;

          const sim = cosineSimilarity(bmA.embedding, bmB.embedding);
          if (sim >= semanticThreshold) {
            addLink(
              bmA.id,
              bmB.id,
              "semantic",
              sim,
              `Similarité IA ${(sim * 100).toFixed(0)}%`
            );
          }
        }
      }
    }

    if (showTagLinks) {
      tagToBmMap.forEach((bmIds, tag) => {
        if (bmIds.length > 1 && bmIds.length <= 15) {
          for (let i = 0; i < bmIds.length; i++) {
            for (let j = i + 1; j < bmIds.length; j++) {
              addLink(bmIds[i], bmIds[j], "tag", 0.6, `Tag commun #${tag}`);
            }
          }
        }
      });
    }

    if (showDomainLinks) {
      domainMap.forEach((bmIds, domain) => {
        if (bmIds.length > 1 && bmIds.length <= 12) {
          for (let i = 0; i < bmIds.length; i++) {
            for (let j = i + 1; j < bmIds.length; j++) {
              addLink(bmIds[i], bmIds[j], "domain", 0.5, `Même domaine (${domain})`);
            }
          }
        }
      });
    }

    const counts = new Map<string, number>();
    rawLinks.forEach((l) => {
      const srcId = typeof l.source === "object" ? (l.source as GraphNode).id : l.source;
      const tgtId = typeof l.target === "object" ? (l.target as GraphNode).id : l.target;
      counts.set(srcId, (counts.get(srcId) || 0) + 1);
      counts.set(tgtId, (counts.get(tgtId) || 0) + 1);
    });

    rawNodes.forEach((n) => {
      n.connectionsCount = counts.get(n.id) || 0;
      if (n.type === "bookmark") {
        n.radius = Math.min(
          22,
          (n.bookmark?.favorite ? 16 : 13) + Math.min(6, n.connectionsCount * 0.8)
        );
      }
    });

    return {
      nodes: rawNodes,
      links: rawLinks,
      categoryMap: catMap,
    };
  }, [
    bookmarks,
    showSemanticLinks,
    showTagLinks,
    showDomainLinks,
    showCategoryHubs,
    semanticThreshold,
  ]);

  const selectedNode = useMemo(() => {
    if (!selectedNodeId) return null;
    return nodes.find((n) => n.id === selectedNodeId) || null;
  }, [selectedNodeId, nodes]);

  const activeNodeId = selectedNodeId || hoveredNodeId;
  const connectedNodeIds = useMemo(() => {
    if (!activeNodeId) return new Set<string>();
    const set = new Set<string>([activeNodeId]);
    links.forEach((l) => {
      const srcId = typeof l.source === "object" ? (l.source as GraphNode).id : l.source;
      const tgtId = typeof l.target === "object" ? (l.target as GraphNode).id : l.target;
      if (srcId === activeNodeId) set.add(tgtId);
      if (tgtId === activeNodeId) set.add(srcId);
    });
    return set;
  }, [activeNodeId, links]);

  const neighborRelations = useMemo(() => {
    if (!selectedNode || selectedNode.type !== "bookmark") return [];
    const relations: { neighbor: GraphNode; type: EdgeType; label?: string; weight: number }[] = [];

    links.forEach((l) => {
      const srcId = typeof l.source === "object" ? (l.source as GraphNode).id : l.source;
      const tgtId = typeof l.target === "object" ? (l.target as GraphNode).id : l.target;
      if (srcId === selectedNode.id) {
        const neighbor = nodes.find((n) => n.id === tgtId);
        if (neighbor) relations.push({ neighbor, type: l.type, label: l.label, weight: l.weight });
      } else if (tgtId === selectedNode.id) {
        const neighbor = nodes.find((n) => n.id === srcId);
        if (neighbor) relations.push({ neighbor, type: l.type, label: l.label, weight: l.weight });
      }
    });

    return relations.sort((a, b) => b.weight - a.weight);
  }, [selectedNode, links, nodes]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const width = canvas.clientWidth || 900;
    const height = canvas.clientHeight || 600;

    const categoryCenters = new Map<string, { x: number; y: number }>();
    const catKeys: string[] = Array.from(categoryMap.keys());
    const angleStep = (2 * Math.PI) / Math.max(1, catKeys.length);
    const clusterRadius = Math.min(width, height) * 0.35;

    catKeys.forEach((cat: string, index: number) => {
      categoryCenters.set(cat, {
        x: Math.cos(index * angleStep) * clusterRadius,
        y: Math.sin(index * angleStep) * clusterRadius,
      });
    });

    const simNodes: GraphNode[] = nodes.map((n) => ({ ...n }));
    const simLinks: GraphLink[] = links.map((l) => ({ ...l }));

    const sim = d3Force
      .forceSimulation<GraphNode, GraphLink>(simNodes)
      .force(
        "link",
        d3Force
          .forceLink<GraphNode, GraphLink>(simLinks)
          .id((d) => (d as GraphNode).id)
          .distance((d) => {
            if (d.type === "category_hub") return 65;
            if (d.type === "semantic") return 90 - d.weight * 30;
            return 80;
          })
          .strength((d) => {
            if (d.type === "category_hub") return 0.7;
            return d.weight * 0.5;
          })
      )
      .force(
        "charge",
        d3Force.forceManyBody<GraphNode>().strength((d) => (d.type === "category" ? -350 : -140))
      )
      .force(
        "collide",
        d3Force.forceCollide<GraphNode>().radius((d) => d.radius + (d.type === "category" ? 18 : 10))
      )
      .force("center", d3Force.forceCenter(0, 0).strength(0.08));

    if (clusterByCategory) {
      sim.force(
        "clusterX",
        d3Force
          .forceX<GraphNode>((d) => {
            const center = d.category ? categoryCenters.get(d.category) : null;
            return center ? center.x : 0;
          })
          .strength(0.12)
      );
      sim.force(
        "clusterY",
        d3Force
          .forceY<GraphNode>((d) => {
            const center = d.category ? categoryCenters.get(d.category) : null;
            return center ? center.y : 0;
          })
          .strength(0.12)
      );
    }

    sim.alpha(0.8).restart();
    simulationRef.current = sim;

    return () => {
      sim.stop();
    };
  }, [nodes, links, clusterByCategory, categoryMap]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const isDark = theme === "dark";
    const fontFamily = '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
    let animId: number;

    const render = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const dpr = window.devicePixelRatio || 1;

      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const { x: tx, y: ty, k } = transformRef.current;
      const centerX = width / 2 + tx;
      const centerY = height / 2 + ty;

      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.scale(k, k);

      const sim = simulationRef.current;
      if (!sim) {
        ctx.restore();
        ctx.restore();
        animId = requestAnimationFrame(render);
        return;
      }

      const simNodes = sim.nodes();
      const simLinks = ((sim.force("link") as any)?.links() as GraphLink[]) || [];
      const hasActiveSelection = Boolean(activeNodeId);

      // 1. Draw Links
      simLinks.forEach((link) => {
        const source = link.source as GraphNode;
        const target = link.target as GraphNode;
        if (!source || !target || source.x === undefined || target.x === undefined) return;

        const isConnectedToActive =
          activeNodeId && (source.id === activeNodeId || target.id === activeNodeId);

        let strokeColor = isDark ? "#2a231d" : "#e3e7ec";
        let lineWidth = 1;
        let lineDash: number[] = [];

        if (link.type === "semantic") {
          strokeColor = isConnectedToActive
            ? isDark
              ? "#ff7a1a"
              : "#161b26"
            : isDark
            ? "rgba(255, 122, 26, 0.42)"
            : "rgba(22, 27, 38, 0.35)";
          lineWidth = 1.2 + link.weight * 1.4;
        } else if (link.type === "tag") {
          strokeColor = isConnectedToActive
            ? isDark
              ? "#4ade80"
              : "#15803d"
            : isDark
            ? "rgba(74, 222, 128, 0.36)"
            : "rgba(21, 128, 61, 0.38)";
          lineWidth = 1.2;
          lineDash = [4, 4];
        } else if (link.type === "domain") {
          strokeColor = isConnectedToActive
            ? isDark
              ? "#d6d3d1"
              : "#5b6575"
            : isDark
            ? "rgba(152, 140, 128, 0.35)"
            : "rgba(122, 132, 148, 0.35)";
          lineWidth = 1;
        } else if (link.type === "category_hub") {
          strokeColor = isConnectedToActive
            ? isDark
              ? "#f5efe9"
              : "#161b26"
            : isDark
            ? "rgba(152, 140, 128, 0.25)"
            : "rgba(122, 132, 148, 0.28)";
          lineWidth = 1.3;
        }

        ctx.save();
        if (hasActiveSelection && !isConnectedToActive) {
          ctx.globalAlpha = isDark ? 0.1 : 0.14;
        } else if (isConnectedToActive) {
          ctx.globalAlpha = 0.95;
          lineWidth += 0.9;
        } else {
          ctx.globalAlpha = isDark ? 0.48 : 0.6;
        }

        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = lineWidth;
        if (lineDash.length > 0) ctx.setLineDash(lineDash);

        ctx.beginPath();
        ctx.moveTo(source.x!, source.y!);
        ctx.lineTo(target.x!, target.y!);
        ctx.stroke();

        if (isConnectedToActive && link.label && k > 0.8) {
          const midX = (source.x! + target.x!) / 2;
          const midY = (source.y! + target.y!) / 2;
          ctx.font = `600 9px ${fontFamily}`;
          ctx.fillStyle = isDark ? "#f5efe9" : "#161b26";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(link.label, midX, midY - 6);
        }

        ctx.restore();
      });

      // 2. Draw Nodes
      simNodes.forEach((node) => {
        if (node.x === undefined || node.y === undefined) return;

        const isSelected = node.id === selectedNodeId;
        const isHovered = node.id === hoveredNodeId;
        const isConnected = connectedNodeIds.has(node.id);

        ctx.save();
        ctx.globalAlpha = hasActiveSelection && !isConnected ? 0.22 : 1;

        if (node.type === "category") {
          ctx.beginPath();
          ctx.arc(node.x, node.y, node.radius + (isSelected || isHovered ? 7 : 3.5), 0, Math.PI * 2);
          ctx.fillStyle = `${node.color}${isDark ? "24" : "22"}`;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
          ctx.fillStyle = isDark ? "#171310" : "#ffffff";
          ctx.fill();
          ctx.lineWidth = isSelected ? 3.5 : 2.2;
          ctx.strokeStyle = node.color;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(node.x, node.y, 4, 0, Math.PI * 2);
          ctx.fillStyle = node.color;
          ctx.fill();

          ctx.font = `700 ${Math.max(10, Math.min(13, 11 * k))}px ${fontFamily}`;
          ctx.fillStyle = isDark ? "#f5efe9" : "#161b26";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";

          const catLabel = node.label.length > 20 ? node.label.slice(0, 19) + "…" : node.label;
          ctx.fillText(catLabel, node.x, node.y + node.radius + 13);

          ctx.font = `500 10px ${fontFamily}`;
          ctx.fillStyle = isDark ? "#988c80" : "#7a8494";
          ctx.fillText(`(${node.connectionsCount})`, node.x, node.y + node.radius + 26);
        } else {
          const bm = node.bookmark;

          if (isSelected || isHovered) {
            ctx.beginPath();
            ctx.arc(node.x, node.y, node.radius + 6, 0, Math.PI * 2);
            ctx.fillStyle = isDark ? "rgba(255, 122, 26, 0.22)" : "rgba(198, 242, 78, 0.45)";
            ctx.fill();
          }

          ctx.beginPath();
          ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
          ctx.fillStyle = isSelected
            ? isDark
              ? "#2b1a0d"
              : "#c6f24e"
            : isDark
            ? "#171310"
            : "#ffffff";
          ctx.fill();

          ctx.lineWidth = isSelected ? 2.8 : bm?.favorite ? 2.4 : 1.8;
          ctx.strokeStyle = bm?.favorite
            ? isDark
              ? "#ff7a1a"
              : "#161b26"
            : node.color;
          ctx.stroke();

          if (bm?.favorite) {
            ctx.fillStyle = isDark ? "#ff7a1a" : "#161b26";
            ctx.font = `700 10px ${fontFamily}`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("★", node.x, node.y);
          } else {
            const initial = (node.label[0] || "•").toUpperCase();
            ctx.fillStyle = isSelected
              ? isDark
                ? "#f5efe9"
                : "#161b26"
              : isDark
              ? "#f5efe9"
              : "#161b26";
            ctx.font = `700 9px ${fontFamily}`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(initial, node.x, node.y);
          }

          if (k > 0.65 || isHovered || isSelected || isConnected) {
            ctx.font = `${isSelected || isHovered ? "700" : "500"} 11px ${fontFamily}`;
            ctx.fillStyle =
              isSelected || isHovered
                ? isDark
                  ? "#f5efe9"
                  : "#161b26"
                : isDark
                ? "#988c80"
                : "#5b6575";
            ctx.textAlign = "center";
            ctx.textBaseline = "top";

            const maxLen = isSelected || isHovered ? 30 : 18;
            const text =
              node.label.length > maxLen ? node.label.slice(0, maxLen - 1) + "…" : node.label;
            ctx.fillText(text, node.x, node.y + node.radius + 5);
          }
        }

        ctx.restore();
      });

      ctx.restore();
      ctx.restore();

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [activeNodeId, selectedNodeId, hoveredNodeId, connectedNodeIds, theme]);

  const getNodeAtPoint = useCallback((screenX: number, screenY: number): GraphNode | null => {
    const canvas = canvasRef.current;
    const sim = simulationRef.current;
    if (!canvas || !sim) return null;

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const { x: tx, y: ty, k } = transformRef.current;

    const worldX = (screenX - (width / 2 + tx)) / k;
    const worldY = (screenY - (height / 2 + ty)) / k;

    const simNodes = sim.nodes();
    for (let i = simNodes.length - 1; i >= 0; i--) {
      const node = simNodes[i];
      if (node.x === undefined || node.y === undefined) continue;
      const dx = worldX - node.x;
      const dy = worldY - node.y;
      const hitDistance = node.radius + 6;
      if (dx * dx + dy * dy <= hitDistance * hitDistance) {
        return node;
      }
    }
    return null;
  }, []);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const hitNode = getNodeAtPoint(mouseX, mouseY);

    if (hitNode) {
      draggedNodeRef.current = hitNode;
      hitNode.fx = hitNode.x;
      hitNode.fy = hitNode.y;
      simulationRef.current?.alphaTarget(0.3).restart();
    } else {
      isDraggingRef.current = true;
      dragStartRef.current = {
        x: mouseX - transformRef.current.x,
        y: mouseY - transformRef.current.y,
      };
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    if (draggedNodeRef.current) {
      const width = rect.width;
      const height = rect.height;
      const { x: tx, y: ty, k } = transformRef.current;

      const worldX = (mouseX - (width / 2 + tx)) / k;
      const worldY = (mouseY - (height / 2 + ty)) / k;

      draggedNodeRef.current.fx = worldX;
      draggedNodeRef.current.fy = worldY;
      return;
    }

    if (isDraggingRef.current) {
      transformRef.current.x = mouseX - dragStartRef.current.x;
      transformRef.current.y = mouseY - dragStartRef.current.y;
      return;
    }

    const hitNode = getNodeAtPoint(mouseX, mouseY);
    if (hitNode) {
      if (hoveredNodeId !== hitNode.id) setHoveredNodeId(hitNode.id);
      if (canvasRef.current) canvasRef.current.style.cursor = "pointer";
    } else {
      if (hoveredNodeId !== null) setHoveredNodeId(null);
      if (canvasRef.current)
        canvasRef.current.style.cursor = isDraggingRef.current ? "grabbing" : "grab";
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (draggedNodeRef.current) {
      draggedNodeRef.current.fx = null;
      draggedNodeRef.current.fy = null;
      draggedNodeRef.current = null;
      simulationRef.current?.alphaTarget(0);
    }

    if (isDraggingRef.current) {
      isDraggingRef.current = false;
    }

    if (rect) {
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const hitNode = getNodeAtPoint(mouseX, mouseY);
      if (hitNode) {
        setSelectedNodeId(hitNode.id);
      }
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const hitNode = getNodeAtPoint(mouseX, mouseY);

    if (hitNode?.bookmark?.url) {
      window.open(hitNode.bookmark.url, "_blank", "noopener,noreferrer");
    } else if (hitNode?.type === "category" && onSelectCategory) {
      onSelectCategory(hitNode.label);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;

    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.15 : 0.88;
    const newK = Math.max(0.2, Math.min(3.5, transformRef.current.k * zoomFactor));

    const width = rect.width;
    const height = rect.height;

    const mouseWorldX = (mouseX - (width / 2 + transformRef.current.x)) / transformRef.current.k;
    const mouseWorldY = (mouseY - (height / 2 + transformRef.current.y)) / transformRef.current.k;

    transformRef.current.k = newK;
    transformRef.current.x = mouseX - width / 2 - mouseWorldX * newK;
    transformRef.current.y = mouseY - height / 2 - mouseWorldY * newK;

    setZoomLevel(newK);
  };

  const handleZoom = (direction: "in" | "out") => {
    const factor = direction === "in" ? 1.25 : 0.8;
    const newK = Math.max(0.2, Math.min(3.5, transformRef.current.k * factor));
    transformRef.current.k = newK;
    setZoomLevel(newK);
  };

  const handleResetView = () => {
    transformRef.current = { x: 0, y: 0, k: 1 };
    setZoomLevel(1);
    simulationRef.current?.alpha(0.5).restart();
  };

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // fallback
    }
  };

  const handleToggleFavorite = async (bm: Bookmark) => {
    try {
      await updateBookmarkInFirestore(bm.id, {
        favorite: !bm.favorite,
      });
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteBookmark = async (bookmark: Bookmark) => {
    if (onDelete) {
      onDelete(bookmark);
      return;
    }
    if (!confirmDelete) {
      setConfirmDelete(true);
      setTimeout(() => setConfirmDelete(false), 3500);
      return;
    }
    try {
      await deleteBookmarkFromFirestore(bookmark.id);
      setSelectedNodeId(null);
    } catch (err) {
      console.error(err);
    }
  };

  const handleExportGraphImage = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const image = canvas.toDataURL("image/png");
    const link = document.createElement("a");
    link.download = `graphe-de-connaissances-${new Date().toISOString().slice(0, 10)}.png`;
    link.href = image;
    link.click();
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch((err) => console.error(err));
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch((err) => console.error(err));
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  return (
    <div
      ref={containerRef}
      className={`relative w-full rounded-card overflow-hidden bg-panel border border-line flex flex-col ${
        isFullscreen ? "fixed inset-0 z-50 rounded-none h-screen" : "h-[750px]"
      }`}
    >
      {/* Top Floating Header / Stats Bar */}
      <div className="absolute top-3.5 left-3.5 right-3.5 z-20 flex flex-wrap items-center justify-between gap-3 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto bg-panel px-3.5 py-2 rounded-ctl border border-line text-[12px]">
          <Share2 className="w-4 h-4 text-ink dark:text-acc" strokeWidth={1.9} />
          <span className="font-bold text-ink">Graphe de Connaissance</span>
          <span className="text-mut">•</span>
          <span className="text-ink font-semibold tabular-nums">{nodes.length} nœuds</span>
          <span className="text-mut">•</span>
          <span className="text-mut tabular-nums">{links.length} interconnexions</span>
          <span className="text-mut hidden sm:inline">•</span>
          <span className="text-mut hidden sm:inline tabular-nums">
            {categoryMap.size} thématiques
          </span>
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={() => setShowSettingsDrawer(!showSettingsDrawer)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-ctl text-[12px] font-semibold border transition-colors cursor-pointer ${
              showSettingsDrawer
                ? "bg-acc border-acc text-accink"
                : "bg-panel hover:bg-hov border-line text-ink"
            }`}
            title="Options & Filtres de relations"
          >
            <Sliders className="w-4 h-4" strokeWidth={1.9} />
            <span className="hidden sm:inline">Options du Graphe</span>
          </button>

          <button
            type="button"
            onClick={handleExportGraphImage}
            className="p-2 rounded-ctl bg-panel hover:bg-hov border border-line text-mut hover:text-ink transition-colors cursor-pointer"
            title="Exporter le graphe en image PNG"
          >
            <Camera className="w-4 h-4" strokeWidth={1.9} />
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-2 rounded-ctl bg-panel hover:bg-hov border border-line text-mut hover:text-ink transition-colors cursor-pointer"
            title={isFullscreen ? "Quitter le plein écran" : "Mode Plein écran"}
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" strokeWidth={1.9} />
            ) : (
              <Maximize2 className="w-4 h-4" strokeWidth={1.9} />
            )}
          </button>
        </div>
      </div>

      {/* Main Interactive Canvas */}
      <canvas
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        className="w-full h-full cursor-grab active:cursor-grabbing block bg-app"
      />

      {/* Bottom-Left Controls Widget */}
      <div className="absolute bottom-3.5 left-3.5 z-20 flex flex-col gap-2 pointer-events-none">
        <div className="flex items-center gap-1 bg-panel p-1 rounded-ctl border border-line pointer-events-auto">
          <button
            type="button"
            onClick={() => handleZoom("in")}
            className="p-1.5 rounded-[5px] text-mut hover:text-ink hover:bg-hov transition-colors cursor-pointer"
            title="Zoom avant"
          >
            <ZoomIn className="w-4 h-4" strokeWidth={1.9} />
          </button>
          <button
            type="button"
            onClick={() => handleZoom("out")}
            className="p-1.5 rounded-[5px] text-mut hover:text-ink hover:bg-hov transition-colors cursor-pointer"
            title="Zoom arrière"
          >
            <ZoomOut className="w-4 h-4" strokeWidth={1.9} />
          </button>
          <div className="h-4 w-[1px] bg-line" />
          <button
            type="button"
            onClick={handleResetView}
            className="p-1.5 rounded-[5px] text-mut hover:text-ink hover:bg-hov transition-colors flex items-center gap-1 text-[11px] font-semibold cursor-pointer"
            title="Centrer et réinitialiser la vue"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.9} />
            <span className="hidden sm:inline">Recentrer</span>
          </button>
          <div className="px-2 text-[11px] font-semibold text-mut tabular-nums">
            {Math.round(zoomLevel * 100)}%
          </div>
        </div>

        <div className="hidden md:flex flex-wrap items-center gap-3 bg-panel px-3 py-2 rounded-ctl border border-line text-[11px] text-mut pointer-events-auto">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-0.5 bg-ink dark:bg-acc rounded-[2px]" />
            <span>Similarité IA (768d)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-0.5 bg-ok rounded-[2px]" />
            <span>Tags partagés</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-0.5 bg-mut rounded-[2px]" />
            <span>Même domaine</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-0.5 bg-ink/60 rounded-[2px]" />
            <span>Hub de catégorie</span>
          </div>
        </div>
      </div>

      {/* Floating Category Bar */}
      <div className="absolute bottom-3.5 right-3.5 z-10 hidden lg:flex items-center gap-1.5 max-w-lg overflow-x-auto p-1.5 bg-panel rounded-ctl border border-line text-[12px]">
        <span className="text-[11px] text-mut px-2 font-semibold">Filtre rapide :</span>
        <button
          type="button"
          onClick={() => {
            if (onSelectCategory) onSelectCategory("all");
            setSelectedNodeId(null);
          }}
          className={`px-2.5 py-1 rounded-[5px] text-[11px] font-semibold transition-colors cursor-pointer ${
            !selectedCategory || selectedCategory === "all"
              ? "bg-acc text-accink"
              : "text-mut hover:text-ink hover:bg-hov"
          }`}
        >
          Tous ({bookmarks.length})
        </button>
        {Array.from(categoryMap.entries())
          .slice(0, 5)
          .map(([catName, bms]) => (
            <button
              key={catName}
              type="button"
              onClick={() => {
                if (onSelectCategory) onSelectCategory(catName);
                setSelectedNodeId(`cat_${catName}`);
              }}
              className={`px-2 py-1 rounded-[5px] text-[11px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                selectedCategory === catName
                  ? "bg-wbg text-ink border border-line"
                  : "text-mut hover:text-ink hover:bg-hov"
              }`}
            >
              <span
                className="w-2 h-2 rounded-[2px] inline-block shrink-0"
                style={{ backgroundColor: getCategoryColor(catName) }}
              />
              <span>{catName}</span>
              <span className="text-mut text-[10px] tabular-nums">({bms.length})</span>
            </button>
          ))}
      </div>

      {/* Settings Drawer */}
      {showSettingsDrawer && (
        <div className="absolute top-16 right-3.5 z-30 w-80 bg-panel border border-line rounded-card p-4 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-line">
            <h3 className="text-[11px] font-bold text-ink uppercase tracking-[0.06em] flex items-center gap-2">
              <Sliders className="w-3.5 h-3.5 text-ink dark:text-acc" strokeWidth={1.9} />
              <span>Paramètres du Graphe</span>
            </h3>
            <button
              type="button"
              onClick={() => setShowSettingsDrawer(false)}
              className="p-1 rounded-ctl text-mut hover:text-ink hover:bg-hov cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.9} />
            </button>
          </div>

          <div className="space-y-2">
            <span className="text-[11px] font-bold text-mut block uppercase tracking-[0.06em]">
              Types de connexions affichées
            </span>

            <label className="flex items-center justify-between text-[12px] text-ink cursor-pointer p-1.5 rounded-ctl hover:bg-hov">
              <span className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-[2px] bg-ink dark:bg-acc" />
                <span>Similarité Sémantique IA</span>
              </span>
              <input
                type="checkbox"
                checked={showSemanticLinks}
                onChange={(e) => setShowSemanticLinks(e.target.checked)}
                className="accent-[var(--acc)] cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between text-[12px] text-ink cursor-pointer p-1.5 rounded-ctl hover:bg-hov">
              <span className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-[2px] bg-ok" />
                <span>Tags en commun</span>
              </span>
              <input
                type="checkbox"
                checked={showTagLinks}
                onChange={(e) => setShowTagLinks(e.target.checked)}
                className="accent-[var(--acc)] cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between text-[12px] text-ink cursor-pointer p-1.5 rounded-ctl hover:bg-hov">
              <span className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-[2px] bg-mut" />
                <span>Même domaine web</span>
              </span>
              <input
                type="checkbox"
                checked={showDomainLinks}
                onChange={(e) => setShowDomainLinks(e.target.checked)}
                className="accent-[var(--acc)] cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between text-[12px] text-ink cursor-pointer p-1.5 rounded-ctl hover:bg-hov">
              <span className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-[2px] bg-ink/60" />
                <span>Nœuds Hubs de Catégories</span>
              </span>
              <input
                type="checkbox"
                checked={showCategoryHubs}
                onChange={(e) => setShowCategoryHubs(e.target.checked)}
                className="accent-[var(--acc)] cursor-pointer"
              />
            </label>
          </div>

          {showSemanticLinks && (
            <div className="pt-2 border-t border-line space-y-1.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-mut">Seuil de similarité IA :</span>
                <span className="text-ink font-bold tabular-nums">
                  {(semanticThreshold * 100).toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min="0.25"
                max="0.85"
                step="0.05"
                value={semanticThreshold}
                onChange={(e) => setSemanticThreshold(parseFloat(e.target.value))}
                className="w-full accent-[var(--acc)] cursor-pointer"
              />
              <p className="text-[11px] text-mut">
                Ajustez pour densifier ou épurer les liens sémantiques entre contenus proches.
              </p>
            </div>
          )}

          <div className="pt-2 border-t border-line">
            <label className="flex items-center justify-between text-[12px] text-ink cursor-pointer p-1.5 rounded-ctl hover:bg-hov">
              <span className="flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" strokeWidth={1.9} />
                <span>Regroupement par catégorie</span>
              </span>
              <input
                type="checkbox"
                checked={clusterByCategory}
                onChange={(e) => setClusterByCategory(e.target.checked)}
                className="accent-[var(--acc)] cursor-pointer"
              />
            </label>
          </div>

          <div className="pt-2 border-t border-line flex justify-end">
            <button
              type="button"
              onClick={() => {
                simulationRef.current?.alpha(0.8).restart();
              }}
              className="w-full py-2 bg-wbg hover:bg-hov border border-line text-ink text-[12px] font-semibold rounded-ctl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.9} />
              <span>Relancer la physique</span>
            </button>
          </div>
        </div>
      )}

      {/* Inspector Sidebar / Node Details Drawer */}
      {selectedNode && (
        <div className="absolute top-16 bottom-3.5 right-3.5 z-30 w-80 sm:w-96 bg-panel border border-line rounded-card flex flex-col overflow-hidden">
          <div className="p-4 border-b border-line flex items-start justify-between gap-3 bg-app">
            <div className="flex items-center gap-2 min-w-0">
              <div
                className="w-3 h-3 rounded-[3px] flex-shrink-0"
                style={{ backgroundColor: selectedNode.color }}
              />
              <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-mut truncate">
                {selectedNode.type === "category"
                  ? "Thématique"
                  : selectedNode.category || "Favori"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedNodeId(null)}
              className="p-1 rounded-ctl text-mut hover:text-ink hover:bg-hov transition-colors cursor-pointer"
              title="Fermer l'inspecteur"
            >
              <X className="w-4 h-4" strokeWidth={1.9} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {selectedNode.type === "category" ? (
              <div className="space-y-4">
                <div>
                  <h3 className="text-[16px] font-bold text-ink tracking-tight">
                    {selectedNode.label}
                  </h3>
                  <p className="text-[12px] text-mut mt-1 tabular-nums">
                    Hub thématique regroupant {selectedNode.connectionsCount} ressources.
                  </p>
                </div>

                <div className="space-y-2">
                  <h4 className="text-[11px] font-bold text-mut uppercase tracking-[0.06em]">
                    Liens rattachés
                  </h4>
                  <div className="space-y-1.5 max-h-80 overflow-y-auto">
                    {categoryMap.get(selectedNode.label)?.map((bm) => (
                      <div
                        key={bm.id}
                        onClick={() => setSelectedNodeId(bm.id)}
                        className="p-2.5 rounded-ctl bg-app hover:bg-hov border border-line text-[12px] cursor-pointer flex items-center justify-between gap-2 transition-colors group"
                      >
                        <span className="text-ink font-medium truncate">{bm.title || bm.url}</span>
                        <ExternalLink
                          className="w-3.5 h-3.5 text-mut group-hover:text-ink flex-shrink-0"
                          strokeWidth={1.9}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : selectedNode.bookmark ? (
              <div className="space-y-4">
                <div>
                  <h3 className="text-[14px] sm:text-[15px] font-bold text-ink tracking-tight leading-snug">
                    {selectedNode.bookmark.title || selectedNode.bookmark.url}
                  </h3>
                  <div className="flex items-center gap-2 mt-1.5 text-[12px] text-mut">
                    <Globe className="w-3.5 h-3.5 shrink-0" strokeWidth={1.9} />
                    <span className="truncate">{selectedNode.bookmark.url}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <a
                    href={selectedNode.bookmark.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-ctl bg-acc text-accink hover:opacity-90 text-[12px] font-bold transition-opacity"
                  >
                    <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.9} />
                    <span>Visiter le lien</span>
                  </a>

                  {onPreview && (
                    <button
                      type="button"
                      onClick={() => onPreview(selectedNode.bookmark!)}
                      className="p-2 rounded-ctl bg-wbg hover:bg-hov border border-line text-mut hover:text-ink transition-colors cursor-pointer"
                      title="Aperçu du lien"
                      aria-label="Aperçu du lien"
                    >
                      <Eye className="w-4 h-4" strokeWidth={1.9} />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopyUrl(selectedNode.bookmark!.url)}
                    className="p-2 rounded-ctl bg-wbg hover:bg-hov border border-line text-mut hover:text-ink transition-colors cursor-pointer"
                    title="Copier l'URL"
                  >
                    {copiedUrl ? (
                      <Check className="w-4 h-4 text-ok" strokeWidth={1.9} />
                    ) : (
                      <Copy className="w-4 h-4" strokeWidth={1.9} />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleToggleFavorite(selectedNode.bookmark!)}
                    className={`p-2 rounded-ctl border transition-colors cursor-pointer ${
                      selectedNode.bookmark.favorite
                        ? "bg-acc border-acc text-accink"
                        : "bg-wbg hover:bg-hov border-line text-mut hover:text-ink"
                    }`}
                    title={
                      selectedNode.bookmark.favorite
                        ? "Retirer des favoris"
                        : "Ajouter aux favoris"
                    }
                  >
                    <Star
                      className={`w-4 h-4 ${selectedNode.bookmark.favorite ? "fill-current" : ""}`}
                      strokeWidth={1.9}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => onEdit(selectedNode.bookmark!)}
                    className="p-2 rounded-ctl bg-wbg hover:bg-hov border border-line text-mut hover:text-ink transition-colors cursor-pointer"
                    title="Modifier ce favori"
                  >
                    <Edit2 className="w-4 h-4" strokeWidth={1.9} />
                  </button>
                </div>

                {selectedNode.bookmark.summary && (
                  <div className="bg-app rounded-card p-3 border border-line space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-mut uppercase tracking-[0.06em]">
                      <Sparkles className="w-3.5 h-3.5 text-ink dark:text-acc" strokeWidth={1.9} />
                      <span>Analyse & Résumé Gemini 3 Flash</span>
                    </div>
                    <p className="text-[12px] text-ink leading-relaxed">
                      {selectedNode.bookmark.summary}
                    </p>
                  </div>
                )}

                {selectedNode.bookmark.tags && selectedNode.bookmark.tags.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-bold text-mut block uppercase tracking-[0.06em]">
                      Tags associés
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedNode.bookmark.tags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            if (onTagClick) onTagClick(tag);
                          }}
                          className="px-2 py-0.5 rounded-[5px] bg-wbg hover:bg-hov text-mut hover:text-ink border border-line text-[11px] font-semibold transition-colors cursor-pointer"
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2 pt-2 border-t border-line">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-mut uppercase tracking-[0.06em]">
                      Connexions dans le Graphe ({neighborRelations.length})
                    </span>
                  </div>

                  {neighborRelations.length === 0 ? (
                    <p className="text-[12px] text-mut">
                      Aucun lien direct avec les seuils actuels. Essayez de réduire le seuil de similarité IA dans les paramètres.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                      {neighborRelations.map(({ neighbor, type, label }, idx) => (
                        <div
                          key={`${neighbor.id}_${idx}`}
                          onClick={() => setSelectedNodeId(neighbor.id)}
                          className="p-2 rounded-ctl bg-app hover:bg-hov border border-line cursor-pointer transition-colors group flex flex-col gap-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] font-semibold text-ink truncate">
                              {neighbor.label}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded-[5px] border ${
                                type === "semantic"
                                  ? "bg-acc text-accink border-acc"
                                  : type === "tag"
                                  ? "bg-okbg text-ok border-ok/30"
                                  : "bg-wbg text-mut border-line"
                              }`}
                            >
                              {type === "semantic"
                                ? "Sémantique"
                                : type === "tag"
                                ? "Tag"
                                : "Domaine"}
                            </span>
                          </div>
                          {label && <span className="text-[10px] text-mut">{label}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-line flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleDeleteBookmark(selectedNode.bookmark!)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-ctl text-[12px] font-semibold transition-colors cursor-pointer ${
                      confirmDelete
                        ? "bg-ko text-white"
                        : "text-mut hover:text-ko hover:bg-kobg"
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.9} />
                    <span>{confirmDelete ? "Confirmer la suppression ?" : "Supprimer"}</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
