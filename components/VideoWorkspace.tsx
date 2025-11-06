"use client";

import { useCallback, useMemo, useReducer, useRef, useState } from "react";
import type { CSSProperties, DragEvent } from "react";
import { StatusBadge } from "./StatusBadge";
import { formatBytes, normalizeTags, uniqueId } from "../lib/utils";
import type { VideoItem, VideoStatus } from "../lib/types";

interface State {
  videos: VideoItem[];
  selected: string[];
}

type Action =
  | { type: "ADD_ITEMS"; items: VideoItem[] }
  | { type: "REMOVE"; id: string }
  | { type: "REMOVE_BATCH"; ids: string[] }
  | { type: "SELECT"; id: string; value: boolean }
  | { type: "SELECT_ALL"; value: boolean }
  | { type: "UPDATE"; id: string; changes: Partial<Omit<VideoItem, "id">> }
  | { type: "BULK_UPDATE"; ids: string[]; changes: Partial<Omit<VideoItem, "id">> }
  | { type: "RESET" };

const initialState: State = {
  videos: [],
  selected: []
};

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "ADD_ITEMS": {
      return {
        ...state,
        videos: [...state.videos, ...action.items]
      };
    }
    case "REMOVE": {
      const videos = state.videos.filter((video) => video.id !== action.id);
      const selected = state.selected.filter((id) => id !== action.id);
      return { videos, selected };
    }
    case "REMOVE_BATCH": {
      const lookup = new Set(action.ids);
      return {
        videos: state.videos.filter((video) => !lookup.has(video.id)),
        selected: state.selected.filter((id) => !lookup.has(id))
      };
    }
    case "SELECT": {
      const selected = action.value
        ? Array.from(new Set([...state.selected, action.id]))
        : state.selected.filter((id) => id !== action.id);
      return { ...state, selected };
    }
    case "SELECT_ALL": {
      return {
        ...state,
        selected: action.value ? state.videos.map((video) => video.id) : []
      };
    }
    case "UPDATE": {
      return {
        ...state,
        videos: state.videos.map((video) =>
          video.id === action.id ? { ...video, ...action.changes } : video
        )
      };
    }
    case "BULK_UPDATE": {
      return {
        ...state,
        videos: state.videos.map((video) =>
          action.ids.includes(video.id) ? { ...video, ...action.changes } : video
        )
      };
    }
    case "RESET":
      return initialState;
    default:
      return state;
  }
}

function createItemsFromFiles(files: FileList): VideoItem[] {
  return Array.from(files).map((file) => ({
    id: uniqueId("file"),
    sourceType: "file" as const,
    file,
    name: file.name,
    status: "draft",
    tags: [],
    notes: "",
    sizeBytes: file.size,
    preview: URL.createObjectURL(file),
    addedAt: Date.now()
  }));
}

function createItemsFromUrls(urls: string[]): VideoItem[] {
  return urls.map((url) => ({
    id: uniqueId("url"),
    sourceType: "url" as const,
    url,
    name: url.replace(/^https?:\/\//, ""),
    status: "draft",
    tags: [],
    notes: "",
    preview: url,
    addedAt: Date.now()
  }));
}

export function VideoWorkspace() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [urlInput, setUrlInput] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dropRef = useRef<HTMLDivElement | null>(null);

  const selectedVideos = useMemo(
    () => state.videos.filter((video) => state.selected.includes(video.id)),
    [state.videos, state.selected]
  );

  const primarySelection = selectedVideos[0] ?? state.videos[0];

  const stats = useMemo(() => {
    const totalSize = state.videos.reduce((sum, video) => sum + (video.sizeBytes ?? 0), 0);
    const statusCounts: Record<VideoStatus, number> = {
      draft: 0,
      ready: 0,
      scheduled: 0
    };
    state.videos.forEach((video) => {
      statusCounts[video.status] += 1;
    });
    return {
      totalCount: state.videos.length,
      totalSize,
      statusCounts
    };
  }, [state.videos]);

  const handleFiles = useCallback((files: FileList) => {
    if (!files || files.length === 0) return;
    const items = createItemsFromFiles(files);
    dispatch({ type: "ADD_ITEMS", items });
  }, []);

  const handleUrlSubmit = useCallback(() => {
    if (!urlInput.trim()) return;
    const urls = urlInput
      .split(/\n|,|\s+/)
      .map((entry) => entry.trim())
      .filter((entry) => entry.startsWith("http"));
    if (urls.length === 0) return;
    const items = createItemsFromUrls(urls);
    dispatch({ type: "ADD_ITEMS", items });
    setUrlInput("");
  }, [urlInput]);

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      const { files } = event.dataTransfer;
      handleFiles(files);
      dropRef.current?.classList.remove("is-dragging");
    },
    [handleFiles]
  );

  const handleDragEnter = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dropRef.current?.classList.add("is-dragging");
  }, []);

  const handleDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget === event.target) {
      dropRef.current?.classList.remove("is-dragging");
    }
  }, []);

  const bulkSetStatus = useCallback(
    (status: VideoStatus) => {
      if (state.selected.length === 0) return;
      dispatch({ type: "BULK_UPDATE", ids: state.selected, changes: { status } });
    },
    [state.selected]
  );

  const applyTagsToSelection = useCallback(
    (tags: string[]) => {
      if (state.selected.length === 0 || tags.length === 0) return;
      const currentLookup = new Map(state.videos.map((video) => [video.id, video.tags] as const));
      state.selected.forEach((id) => {
        const current = currentLookup.get(id) ?? [];
        const merged = Array.from(new Set([...current, ...tags]));
        dispatch({ type: "UPDATE", id, changes: { tags: merged } });
      });
    },
    [state.selected, state.videos]
  );

  const removeVideo = useCallback((id: string) => {
    const video = state.videos.find((item) => item.id === id);
    if (video?.preview && video.sourceType === "file") {
      URL.revokeObjectURL(video.preview);
    }
    dispatch({ type: "REMOVE", id });
  }, [state.videos]);

  const clearWorkspace = useCallback(() => {
    state.videos.forEach((video) => {
      if (video.preview && video.sourceType === "file") {
        URL.revokeObjectURL(video.preview);
      }
    });
    dispatch({ type: "RESET" });
  }, [state.videos]);

  const updatePrimary = useCallback(
    (changes: Partial<Omit<VideoItem, "id">>) => {
      if (!primarySelection) return;
      dispatch({ type: "UPDATE", id: primarySelection.id, changes });
    },
    [primarySelection]
  );

  const onTagInput = useCallback(
    (value: string) => {
      const tags = normalizeTags(value);
      if (!primarySelection) return;
      dispatch({ type: "UPDATE", id: primarySelection.id, changes: { tags } });
    },
    [primarySelection]
  );

  const onBulkTagInput = useCallback(
    (value: string) => {
      const tags = normalizeTags(value);
      applyTagsToSelection(tags);
    },
    [applyTagsToSelection]
  );

  const totalRuntime = useMemo(() => {
    return state.videos.reduce((sum, video) => sum + (video.duration ?? 0), 0);
  }, [state.videos]);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "2.5rem",
        padding: "3rem 0 5rem"
      }}
      className="container"
    >
      <header
        style={{
          display: "grid",
          gap: "1.5rem",
          padding: "2rem",
          borderRadius: "24px",
          background:
            "linear-gradient(145deg, rgba(30, 64, 175, 0.8), rgba(147, 51, 234, 0.65))",
          boxShadow: "0 20px 60px rgba(23, 37, 84, 0.45)"
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <span
              style={{
                display: "inline-flex",
                width: "48px",
                height: "48px",
                borderRadius: "16px",
                alignItems: "center",
                justifyContent: "center",
                background: "rgba(191, 219, 254, 0.16)",
                border: "1px solid rgba(191, 219, 254, 0.28)"
              }}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#bfdbfe" strokeWidth="1.6">
                <path d="M4 7.5V16.5C4 18.43 5.57 20 7.5 20H16.5C18.43 20 20 18.43 20 16.5V7.5C20 5.57 18.43 4 16.5 4H7.5C5.57 4 4 5.57 4 7.5Z" />
                <path d="M10 9L16 12L10 15V9Z" fill="#dbeafe" strokeWidth="0" />
              </svg>
            </span>
            <div>
              <p style={{ margin: 0, fontSize: "0.9rem", opacity: 0.9 }}>Bulk Video Ops Suite</p>
              <h1 style={{ margin: 0, fontSize: "2.5rem", lineHeight: 1.1 }}>Build & publish videos at scale</h1>
            </div>
          </div>
          <p style={{ margin: 0, maxWidth: "680px", opacity: 0.88 }}>
            Drag in raw footage, drop in remote assets, enrich metadata, and orchestrate releases in a single control
            plane designed for high-volume video teams.
          </p>
        </div>
        <div
          style={{
            display: "grid",
            gap: "1rem",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))"
          }}
        >
          <StatCard title="Total videos" value={stats.totalCount.toString()} caption="Across current batch" />
          <StatCard title="Total runtime" value={formatRuntime(totalRuntime)} caption="hh:mm estimated" />
          <StatCard title="Disk footprint" value={formatBytes(stats.totalSize)} caption="raw uploads" />
          <StatCard
            title="Stage distribution"
            value={`${stats.statusCounts.draft}/${stats.statusCounts.ready}/${stats.statusCounts.scheduled}`}
            caption="draft · ready · scheduled"
          />
        </div>
      </header>

      <section
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 2.2fr) minmax(0, 1fr)",
          gap: "2rem"
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "1.5rem",
            background: "rgba(15, 23, 42, 0.75)",
            borderRadius: "24px",
            border: "1px solid rgba(148, 163, 184, 0.12)",
            padding: "1.75rem"
          }}
        >
          <div
            ref={dropRef}
            onDrop={handleDrop}
            onDragOver={(event) => event.preventDefault()}
            onDragEnter={handleDragEnter}
            onDragLeave={handleDragLeave}
            onClick={() => fileInputRef.current?.click()}
            style={{
              border: "1.5px dashed rgba(148, 163, 184, 0.32)",
              borderRadius: "20px",
              padding: "2rem",
              textAlign: "center",
              cursor: "pointer",
              transition: "all 0.2s",
              background: "rgba(30, 41, 59, 0.65)"
            }}
            className="dropzone"
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="video/*"
              style={{ display: "none" }}
              onChange={(event) => {
                if (event.target.files) {
                  handleFiles(event.target.files);
                  event.target.value = "";
                }
              }}
            />
            <p style={{ fontSize: "1.1rem", fontWeight: 600, marginBottom: "0.5rem" }}>
              Drop video files here
            </p>
            <p style={{ margin: 0, fontSize: "0.9rem", opacity: 0.7 }}>
              or click to browse — we support multi-gig ingest & auto metadata hydration.
            </p>
          </div>

          <div
            style={{
              display: "grid",
              gap: "1rem",
              border: "1px solid rgba(148, 163, 184, 0.1)",
              borderRadius: "18px",
              padding: "1.5rem",
              background: "rgba(15, 23, 42, 0.95)"
            }}
          >
            <p style={{ margin: 0, fontWeight: 600 }}>Ingest from URLs</p>
            <textarea
              value={urlInput}
              onChange={(event) => setUrlInput(event.target.value)}
              placeholder="Paste URLs or CDN paths — separated by spaces, commas, or new lines"
              rows={3}
              style={{
                width: "100%",
                borderRadius: "12px",
                background: "rgba(30, 41, 59, 0.75)",
                border: "1px solid rgba(148, 163, 184, 0.18)",
                color: "inherit",
                padding: "0.75rem",
                resize: "vertical"
              }}
            />
            <button
              type="button"
              onClick={handleUrlSubmit}
              style={{
                justifySelf: "flex-start",
                background: "linear-gradient(120deg, #6366f1, #8b5cf6)",
                border: 0,
                borderRadius: "12px",
                color: "white",
                padding: "0.55rem 1.1rem",
                fontWeight: 600,
                cursor: "pointer",
                boxShadow: "0 12px 24px rgba(99, 102, 241, 0.35)"
              }}
            >
              Add URLs to batch
            </button>
          </div>

          {state.videos.length > 0 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: "1rem"
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={state.selected.length === state.videos.length && state.videos.length > 0}
                    onChange={(event) =>
                      dispatch({ type: "SELECT_ALL", value: event.target.checked })
                    }
                  />
                  <span style={{ fontSize: "0.9rem", opacity: 0.76 }}>Select all</span>
                </label>
                <span style={{ fontSize: "0.85rem", opacity: 0.65 }}>
                  {state.selected.length} selected
                </span>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <BulkActionButton onClick={() => bulkSetStatus("ready")} label="Mark ready" />
                <BulkActionButton onClick={() => bulkSetStatus("scheduled")} label="Schedule" />
                <BulkActionButton
                  onClick={() => {
                    const tags = prompt("Tags to append (comma separated)");
                    if (tags) {
                      onBulkTagInput(tags);
                    }
                  }}
                  label="Append tags"
                />
                <BulkActionButton
                  danger
                  onClick={() => {
                    const ids = state.selected;
                    const targets = state.videos.filter((video) => ids.includes(video.id));
                    targets.forEach((video) => {
                      if (video.preview && video.sourceType === "file") {
                        URL.revokeObjectURL(video.preview);
                      }
                    });
                    dispatch({ type: "REMOVE_BATCH", ids });
                  }}
                  label="Remove"
                />
              </div>
            </div>
          )}

          <div
            style={{
              display: "grid",
              borderRadius: "18px",
              overflow: "hidden",
              border: "1px solid rgba(148, 163, 184, 0.12)",
              maxHeight: "480px",
              position: "relative"
            }}
          >
            <div style={{ display: "grid", gridTemplateColumns: "48px 1.8fr 1fr 1fr 120px", gap: "0.75rem", padding: "0.75rem 1.25rem", background: "rgba(21, 30, 48, 0.95)", fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: "0.08em", color: "rgba(148, 163, 184, 0.75)", position: "sticky", top: 0, zIndex: 2 }}>
              <span />
              <span>Asset</span>
              <span>Tags</span>
              <span>Size</span>
              <span>Status</span>
            </div>
            <div style={{ overflowY: "auto" }}>
              {state.videos.map((video) => (
                <article
                  key={video.id}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "48px 1.8fr 1fr 1fr 120px",
                    gap: "0.75rem",
                    alignItems: "center",
                    padding: "0.85rem 1.25rem",
                    background: state.selected.includes(video.id)
                      ? "rgba(79, 70, 229, 0.13)"
                      : "rgba(15, 23, 42, 0.75)",
                    borderBottom: "1px solid rgba(148, 163, 184, 0.08)",
                    transition: "background 0.2s"
                  }}
                >
                  <input
                    type="checkbox"
                    checked={state.selected.includes(video.id)}
                    onChange={(event) =>
                      dispatch({ type: "SELECT", id: video.id, value: event.target.checked })
                    }
                  />
                  <div style={{ display: "flex", alignItems: "center", gap: "0.8rem" }}>
                    <div
                      style={{
                        width: "64px",
                        height: "40px",
                        background: "rgba(15, 23, 42, 0.85)",
                        borderRadius: "10px",
                        overflow: "hidden",
                        border: "1px solid rgba(148, 163, 184, 0.12)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center"
                      }}
                    >
                      {video.preview ? (
                        <video
                          src={video.preview}
                          style={{ width: "100%", height: "100%", objectFit: "cover" }}
                          muted
                          playsInline
                        />
                      ) : (
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="rgba(148, 163, 184, 0.45)" strokeWidth="1.6">
                          <rect x="4" y="4" width="16" height="16" rx="3" />
                          <path d="M10 9L15 12L10 15V9Z" fill="rgba(148, 163, 184, 0.45)" strokeWidth="0" />
                        </svg>
                      )}
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
                      <strong style={{ fontSize: "0.95rem" }}>{video.name}</strong>
                      <span style={{ fontSize: "0.75rem", opacity: 0.6 }}>
                        {video.sourceType === "file" ? "Local upload" : "Remote"}
                      </span>
                    </div>
                  </div>
                  <span style={{ fontSize: "0.85rem", opacity: 0.8 }}>
                    {video.tags.length > 0 ? video.tags.join(", ") : "–"}
                  </span>
                  <span style={{ fontSize: "0.85rem", opacity: 0.8 }}>{formatBytes(video.sizeBytes)}</span>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                    <StatusBadge status={video.status} />
                    <button
                      type="button"
                      onClick={() => removeVideo(video.id)}
                      style={{
                        background: "transparent",
                        border: 0,
                        color: "rgba(248, 113, 113, 0.85)",
                        cursor: "pointer"
                      }}
                    >
                      ×
                    </button>
                  </div>
                </article>
              ))}
              {state.videos.length === 0 && (
                <div
                  style={{
                    padding: "3rem 1.5rem",
                    textAlign: "center",
                    opacity: 0.6
                  }}
                >
                  Start by dragging files or pasting URLs to build your batch.
                </div>
              )}
            </div>
          </div>
        </div>

        <aside
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "1.5rem"
          }}
        >
          <div
            style={{
              background: "rgba(15, 23, 42, 0.85)",
              borderRadius: "24px",
              border: "1px solid rgba(148, 163, 184, 0.14)",
              padding: "1.75rem",
              display: "flex",
              flexDirection: "column",
              gap: "1.25rem"
            }}
          >
            <div>
              <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Metadata console</h2>
              <p style={{ margin: 0, fontSize: "0.85rem", opacity: 0.65 }}>
                {primarySelection
                  ? "Edit the highlighted asset or apply bulk adjustments."
                  : "Select a video to begin metadata enrichment."}
              </p>
            </div>
            {primarySelection ? (
              <div style={{ display: "grid", gap: "1rem" }}>
                <Field label="Title">
                  <input
                    type="text"
                    value={primarySelection.name}
                    onChange={(event) => updatePrimary({ name: event.target.value })}
                    style={inputStyle}
                  />
                </Field>
                <Field label="Stage">
                  <select
                    value={primarySelection.status}
                    onChange={(event) => updatePrimary({ status: event.target.value as VideoStatus })}
                    style={inputStyle}
                  >
                    <option value="draft">Draft</option>
                    <option value="ready">Ready</option>
                    <option value="scheduled">Scheduled</option>
                  </select>
                </Field>
                <Field label="Tags">
                  <input
                    type="text"
                    value={primarySelection.tags.join(", ")}
                    placeholder="Comma separated"
                    onChange={(event) => onTagInput(event.target.value)}
                    style={inputStyle}
                  />
                </Field>
                <Field label="Notes">
                  <textarea
                    value={primarySelection.notes}
                    rows={4}
                    onChange={(event) => updatePrimary({ notes: event.target.value })}
                    style={{ ...inputStyle, resize: "vertical" }}
                  />
                </Field>
                <Field label="Duration (seconds)">
                  <input
                    type="number"
                    min={0}
                    value={primarySelection.duration ?? ""}
                    onChange={(event) =>
                      updatePrimary({ duration: Number(event.target.value) || undefined })
                    }
                    style={inputStyle}
                  />
                </Field>
              </div>
            ) : (
              <div
                style={{
                  padding: "2rem 1.5rem",
                  borderRadius: "16px",
                  border: "1px dashed rgba(148, 163, 184, 0.18)",
                  textAlign: "center",
                  opacity: 0.65
                }}
              >
                No video selected.
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => {
                  if (selectedVideos.length === 0) return;
                  const json = JSON.stringify(
                    selectedVideos.map(({ file, ...rest }) => rest),
                    null,
                    2
                  );
                  const blob = new Blob([json], { type: "application/json" });
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = `video-batch-${Date.now()}.json`;
                  link.click();
                  URL.revokeObjectURL(url);
                }}
                style={{ ...buttonStyle, flex: 1 }}
              >
                Export selection JSON
              </button>
              <button
                type="button"
                onClick={() => clearWorkspace()}
                style={{
                  ...buttonStyle,
                  flex: 1,
                  background: "rgba(248, 113, 113, 0.12)",
                  color: "#fca5a5",
                  boxShadow: "none"
                }}
              >
                Clear workspace
              </button>
            </div>
          </div>

          <div
            style={{
              background: "rgba(30, 41, 59, 0.85)",
              borderRadius: "22px",
              border: "1px solid rgba(148, 163, 184, 0.14)",
              padding: "1.5rem",
              display: "grid",
              gap: "0.75rem"
            }}
          >
            <h3 style={{ margin: 0, fontSize: "1rem" }}>Distribution plan</h3>
            <p style={{ margin: 0, fontSize: "0.85rem", opacity: 0.65 }}>
              Quick snapshot of where your next launch cycle stands.
            </p>
            <ul style={{ margin: 0, paddingLeft: "1rem", display: "grid", gap: "0.5rem" }}>
              <li>Draft queue: {stats.statusCounts.draft} assets</li>
              <li>Review ready: {stats.statusCounts.ready} assets</li>
              <li>Scheduled for release: {stats.statusCounts.scheduled} assets</li>
            </ul>
            <p style={{ margin: 0, fontSize: "0.85rem", opacity: 0.65 }}>
              Tip: push statuses to scheduled and trigger your automation pipeline downstream once approved.
            </p>
          </div>
        </aside>
      </section>
    </div>
  );
}

const inputStyle: CSSProperties = {
  width: "100%",
  borderRadius: "12px",
  background: "rgba(30, 41, 59, 0.75)",
  border: "1px solid rgba(148, 163, 184, 0.2)",
  color: "inherit",
  padding: "0.65rem 0.85rem",
  fontSize: "0.95rem"
};

const buttonStyle: CSSProperties = {
  background: "linear-gradient(120deg, #0ea5e9, #6366f1)",
  border: 0,
  borderRadius: "12px",
  color: "white",
  padding: "0.6rem 1rem",
  fontWeight: 600,
  cursor: "pointer",
  boxShadow: "0 12px 24px rgba(99, 102, 241, 0.25)",
  display: "inline-flex",
  justifyContent: "center"
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "grid", gap: "0.45rem", fontSize: "0.85rem" }}>
      <span style={{ opacity: 0.7 }}>{label}</span>
      {children}
    </label>
  );
}

function StatCard({ title, value, caption }: { title: string; value: string; caption: string }) {
  return (
    <div
      style={{
        padding: "1.25rem",
        borderRadius: "20px",
        border: "1px solid rgba(191, 219, 254, 0.22)",
        background: "rgba(15, 23, 42, 0.65)",
        display: "grid",
        gap: "0.35rem"
      }}
    >
      <span style={{ fontSize: "0.75rem", letterSpacing: "0.12em", textTransform: "uppercase", opacity: 0.75 }}>{title}</span>
      <strong style={{ fontSize: "1.8rem" }}>{value}</strong>
      <span style={{ fontSize: "0.75rem", opacity: 0.65 }}>{caption}</span>
    </div>
  );
}

function formatRuntime(seconds: number) {
  if (!seconds) return "0s";
  const hrs = Math.floor(seconds / 3600)
    .toString()
    .padStart(2, "0");
  const mins = Math.floor((seconds % 3600) / 60)
    .toString()
    .padStart(2, "0");
  const secs = Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0");
  return `${hrs}:${mins}:${secs}`;
}

function BulkActionButton({ label, onClick, danger }: { label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        background: danger ? "rgba(248, 113, 113, 0.12)" : "rgba(96, 165, 250, 0.14)",
        color: danger ? "#fca5a5" : "#bfdbfe",
        border: "1px solid rgba(148, 163, 184, 0.18)",
        borderRadius: "999px",
        padding: "0.45rem 0.95rem",
        fontSize: "0.85rem",
        fontWeight: 600,
        cursor: "pointer"
      }}
    >
      {label}
    </button>
  );
}
