"use client";

import { hasNewerVersion } from "@/lib/version-utils";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  MoreHorizontal,
  RefreshCw,
  CheckCheck,
  ShieldCheck,
  ShieldOff,
  CalendarClock,
  CalendarCheck,
  Eye,
  type LucideIcon,
} from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Tag } from "@/components/ui/tag";
import { useTranslation, useDateSettings } from "@/i18n/config";
import { formatAppDate } from "@/lib/format-date";
import { cn } from "@/utils/cn";

/** Fields of an item that carry the "accept the risk" and "remediation" decisions. */
export interface DecisionFields {
  riskAcceptedAt?: string | null;
  riskAcceptedBy?: string | null;
  riskAcceptedReason?: string | null;
  riskAcceptedUntil?: string | null;
  remediationOwner?: string | null;
  remediationDueDate?: string | null;
  remediationNote?: string | null;
}

/** An acceptance only counts until its expiry date; after that the item is at risk again. */
export function isRiskAccepted(item: DecisionFields, now = new Date()): boolean {
  if (!item.riskAcceptedUntil) return false;
  const until = new Date(item.riskAcceptedUntil);
  return !isNaN(until.getTime()) && until > now;
}

export function hasRemediation(item: DecisionFields): boolean {
  return !!item.remediationOwner && !!item.remediationDueDate;
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function isRemediationOverdue(item: DecisionFields): boolean {
  return hasRemediation(item) && (item.remediationDueDate as string) < todayIso();
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? "");
}

/** Pills shown next to the status: "Risk accepted" and "Remediation · date" / "Remediation overdue". */
export function DecisionPills({ item }: { item: DecisionFields }) {
  const t = useTranslation();
  const dateSettings = useDateSettings();
  const r = t.rowActions;
  const accepted = isRiskAccepted(item);
  const remediation = hasRemediation(item);
  if (!accepted && !remediation) return null;

  const dueLabel = remediation ? formatAppDate(`${item.remediationDueDate}T12:00:00`, dateSettings, "date") : "";
  const overdue = isRemediationOverdue(item);

  return (
    <>
      {accepted && (
        <Tag
          tone="accepted"
          title={fill(r.riskAcceptedTooltip, {
            by: item.riskAcceptedBy ?? "—",
            on: formatAppDate(item.riskAcceptedAt, dateSettings, "date"),
            until: formatAppDate(item.riskAcceptedUntil, dateSettings, "date"),
            reason: item.riskAcceptedReason ?? "—",
          })}
        >
          <ShieldCheck aria-hidden="true" />
          {r.riskAccepted}
        </Tag>
      )}
      {remediation && (
        <Tag
          tone={overdue ? "danger" : "info"}
          title={fill(r.remediationTooltip, {
            owner: item.remediationOwner ?? "—",
            date: dueLabel,
            note: item.remediationNote ? ` ${item.remediationNote}` : "",
          })}
        >
          <CalendarClock aria-hidden="true" />
          {overdue ? r.remediationOverdue : fill(r.remediationPill, { date: dueLabel })}
        </Tag>
      )}
    </>
  );
}

interface MenuEntry {
  key: string;
  icon: LucideIcon;
  label: string;
  hint?: string;
  onSelect: () => void;
}

interface RowActionsMenuProps {
  itemName: string;
  /** Groups separated by a divider; empty groups are skipped. */
  groups: { label?: string; entries: (MenuEntry | false | null | undefined)[] }[];
}

/**
 * "…" button with a small menu. The menu is rendered in a portal with fixed positioning,
 * so the scrolling table container never clips it.
 */
export function RowActionsMenu({ itemName, groups }: RowActionsMenuProps) {
  const t = useTranslation();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => setOpen(false), []);

  useLayoutEffect(() => {
    if (!open || !buttonRef.current || !menuRef.current) return;
    const b = buttonRef.current.getBoundingClientRect();
    const m = menuRef.current.getBoundingClientRect();
    let top = b.bottom + 4;
    if (top + m.height > window.innerHeight - 8) top = Math.max(8, b.top - m.height - 4);
    const left = Math.max(8, Math.min(b.right - m.width, window.innerWidth - m.width - 8));
    setPos({ top, left });
    menuRef.current.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node) || buttonRef.current?.contains(e.target as Node)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        buttonRef.current?.focus();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? []);
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
        items[next]?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open, close]);

  const visibleGroups = groups
    .map((g) => ({ ...g, entries: g.entries.filter(Boolean) as MenuEntry[] }))
    .filter((g) => g.entries.length > 0);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={fill(t.rowActions.openMenu, { name: itemName })}
        title={t.rowActions.menu}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setPos(null);
          setOpen((o) => !o);
        }}
        className={cn(
          "inline-grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors",
          "hover:bg-control-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          open && "bg-control-hover text-foreground"
        )}
      >
        <MoreHorizontal className="size-4" aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={fill(t.rowActions.openMenu, { name: itemName })}
            onClick={(e) => e.stopPropagation()}
            style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
            className="fixed z-50 min-w-60 rounded-lg border bg-card p-1 shadow-xl"
          >
            {visibleGroups.map((group, gi) => (
              <div key={gi} role="group">
                {gi > 0 && <div className="my-1 border-t" role="separator" />}
                {group.label && (
                  <div className="px-2.5 pb-0.5 pt-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {group.label}
                  </div>
                )}
                {group.entries.map((entry) => (
                  <button
                    key={entry.key}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      close();
                      entry.onSelect();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-control-hover focus-visible:bg-control-hover focus-visible:outline-none"
                  >
                    <entry.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="flex-1">{entry.label}</span>
                    {entry.hint && <span className="font-mono text-[11px] text-muted-foreground">{entry.hint}</span>}
                  </button>
                ))}
              </div>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}

/** Builds the menu entries for one item, shared by the table and the phone cards. */
export function buildRowMenuGroups(opts: {
  item: DecisionFields & { checkMethod: string; currentVersion: string | null; latestVersion: string | null };
  t: ReturnType<typeof useTranslation>;
  onCheck: () => void;
  onAcknowledge: () => void;
  onAcceptRisk: () => void;
  onRevokeRisk: () => void;
  onRemediation: () => void;
  onCloseRemediation: () => void;
  onDetails: () => void;
}): RowActionsMenuProps["groups"] {
  const { item, t } = opts;
  const r = t.rowActions;
  const outdated = hasNewerVersion(item.currentVersion, item.latestVersion);
  const accepted = isRiskAccepted(item);
  const remediation = hasRemediation(item);
  return [
    {
      entries: [
        item.checkMethod !== "manual" && { key: "check", icon: RefreshCw, label: t.dashboard.checkNow, onSelect: opts.onCheck },
        outdated && {
          key: "ack",
          icon: CheckCheck,
          label: t.dashboard.acknowledge,
          hint: item.latestVersion ?? undefined,
          onSelect: opts.onAcknowledge,
        },
      ],
    },
    {
      label: r.decision,
      entries: [
        accepted
          ? { key: "revoke", icon: ShieldOff, label: r.revokeRisk, onSelect: opts.onRevokeRisk }
          : { key: "accept", icon: ShieldCheck, label: r.acceptRisk, onSelect: opts.onAcceptRisk },
        { key: "remediation", icon: CalendarClock, label: remediation ? r.editRemediation : r.planRemediation, onSelect: opts.onRemediation },
        remediation && { key: "closeRemediation", icon: CalendarCheck, label: r.closeRemediation, onSelect: opts.onCloseRemediation },
      ],
    },
    { entries: [{ key: "details", icon: Eye, label: r.viewDetails, onSelect: opts.onDetails }] },
  ];
}

function addDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const PRESETS = [30, 90, 180] as const;

export function AcceptRiskDialog({
  open,
  itemName,
  onClose,
  onConfirm,
}: {
  open: boolean;
  itemName: string;
  onClose: () => void;
  onConfirm: (reason: string, untilIsoDate: string) => Promise<boolean>;
}) {
  const t = useTranslation();
  const r = t.rowActions;
  const [reason, setReason] = useState("");
  const [preset, setPreset] = useState<number | "custom">(90);
  const [customDate, setCustomDate] = useState(addDays(90));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setReason("");
      setPreset(90);
      setCustomDate(addDays(90));
      setError(null);
    }
  }, [open]);

  const submit = async () => {
    if (reason.trim().length < 3) {
      setError(r.reasonRequired);
      return;
    }
    const until = preset === "custom" ? customDate : addDays(preset);
    setSaving(true);
    // End of the chosen day, local time.
    const ok = await onConfirm(reason.trim(), new Date(`${until}T23:59:59`).toISOString());
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title={r.acceptRiskTitle}>
      <p className="mb-4 text-sm text-muted-foreground">{itemName}</p>
      <label htmlFor="risk-reason" className="mb-1.5 block text-sm font-medium">
        {r.reasonLabel}
      </label>
      <textarea
        id="risk-reason"
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
          if (error) setError(null);
        }}
        placeholder={r.reasonPlaceholder}
        rows={3}
        maxLength={1000}
        aria-invalid={!!error}
        className={cn(
          "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          error && "border-destructive"
        )}
      />
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}

      <p className="mb-1.5 mt-4 text-sm font-medium">{r.validUntil}</p>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={r.validUntil}>
        {PRESETS.map((d) => (
          <button
            key={d}
            type="button"
            role="radio"
            aria-checked={preset === d}
            onClick={() => setPreset(d)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs",
              preset === d ? "border-primary bg-primary/10 text-primary" : "hover:bg-control-hover"
            )}
          >
            {d === 30 ? r.days30 : d === 90 ? r.days90 : r.months6}
          </button>
        ))}
        <button
          type="button"
          role="radio"
          aria-checked={preset === "custom"}
          onClick={() => setPreset("custom")}
          className={cn(
            "rounded-full border px-3 py-1 text-xs",
            preset === "custom" ? "border-primary bg-primary/10 text-primary" : "hover:bg-control-hover"
          )}
        >
          {r.customDate}
        </button>
      </div>
      {preset === "custom" && (
        <input
          type="date"
          value={customDate}
          min={addDays(1)}
          max={addDays(366)}
          onChange={(e) => setCustomDate(e.target.value)}
          aria-label={r.validUntil}
          className="mt-2 h-9 rounded-lg border border-input bg-background px-3 text-sm"
        />
      )}
      <p className="mt-3 text-xs text-muted-foreground">{r.expiryHint}</p>

      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          {t.common.cancel}
        </Button>
        <Button onClick={submit} loading={saving}>
          {r.confirmAccept}
        </Button>
      </div>
    </Dialog>
  );
}

export function RemediationDialog({
  open,
  itemName,
  initial,
  defaultOwner,
  onClose,
  onConfirm,
}: {
  open: boolean;
  itemName: string;
  initial: DecisionFields | null;
  defaultOwner: string;
  onClose: () => void;
  onConfirm: (owner: string, dueDate: string, note: string) => Promise<boolean>;
}) {
  const t = useTranslation();
  const r = t.rowActions;
  const [owner, setOwner] = useState("");
  const [dueDate, setDueDate] = useState(addDays(14));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setOwner(initial?.remediationOwner ?? defaultOwner);
      setDueDate(initial?.remediationDueDate ?? addDays(14));
      setNote(initial?.remediationNote ?? "");
    }
  }, [open, initial, defaultOwner]);

  const valid = owner.trim().length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(dueDate);

  const submit = async () => {
    if (!valid) return;
    setSaving(true);
    const ok = await onConfirm(owner.trim(), dueDate, note.trim());
    setSaving(false);
    if (ok) onClose();
  };

  const inputCls =
    "h-9 w-full rounded-lg border border-input bg-background px-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <Dialog open={open} onClose={onClose} title={r.remediationTitle}>
      <p className="mb-4 text-sm text-muted-foreground">{itemName}</p>
      <div className="space-y-4">
        <div>
          <label htmlFor="rem-owner" className="mb-1.5 block text-sm font-medium">
            {r.ownerLabel}
          </label>
          <input id="rem-owner" value={owner} onChange={(e) => setOwner(e.target.value)} maxLength={200} className={inputCls} />
        </div>
        <div>
          <label htmlFor="rem-due" className="mb-1.5 block text-sm font-medium">
            {r.dueDateLabel}
          </label>
          <input id="rem-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor="rem-note" className="mb-1.5 block text-sm font-medium">
            {r.noteLabel}
          </label>
          <input
            id="rem-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={r.notePlaceholder}
            maxLength={1000}
            className={inputCls}
          />
        </div>
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          {t.common.cancel}
        </Button>
        <Button onClick={submit} loading={saving} disabled={!valid}>
          {r.confirmRemediation}
        </Button>
      </div>
    </Dialog>
  );
}
