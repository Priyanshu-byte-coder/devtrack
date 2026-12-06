"use client";

import { useState, useEffect, useId } from "react";
import { ChevronLeft, ChevronRight, CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";
import { getLocalDateString, toDateStr } from "@/lib/date-utils";

interface DatePickerProps {
  value: string;
  onChange: (value: string) => void;
  max?: string;
  min?: string;
  label?: string;
  locale?: string;
  className?: string;
  disabled?: boolean;
}

export function DatePicker({
  value,
  onChange,
  max: maxDate,
  min = "1900-01-01",
  label = "Select date",
  locale = "en-US",
  className,
  disabled = false,
}: DatePickerProps) {
  const id = useId();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = getLocalDateString(timezone);
  const max = maxDate ?? today;

  const [open, setOpen] = useState(false);

  const [month, setMonth] = useState(() => {
    const date = new Date(`${value || max}T00:00:00Z`);
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  });

  useEffect(() => {
    if (value) {
      const date = new Date(`${value}T00:00:00Z`);

      if (!Number.isNaN(date.getTime())) {
        setMonth(
          new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1))
        );
      }
    }
  }, [value]);

  const year = month.getUTCFullYear();
  const monthIndex = month.getUTCMonth();

  const firstDay = month.getUTCDay();

  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

  const minYear = Number(min.slice(0, 4));
  const maxYear = Number(max.slice(0, 4));

  const years = Array.from(
    { length: Math.max(0, maxYear - minYear + 1) },
    (_, index) => minYear + index
  );

  const monthFormatter = new Intl.DateTimeFormat(locale, {
    month: "long",
    timeZone: "UTC",
  });

  const weekdayFormatter = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    timeZone: "UTC",
  });

  const weekdays = Array.from({ length: 7 }, (_, index) =>
    weekdayFormatter.format(new Date(Date.UTC(2024, 0, 7 + index)))
  );

  const displayValue = value
    ? new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${value}T00:00:00Z`))
    : label;

  const previousMonth = new Date(Date.UTC(year, monthIndex - 1, 1));

  const previousMonthEnd = new Date(Date.UTC(year, monthIndex, 0));

  const nextMonth = new Date(Date.UTC(year, monthIndex + 1, 1));

  function selectDate(date: string) {
    if (date < min || date > max) return;

    onChange(date);
    setOpen(false);
    document.getElementById(id)?.focus();
  }

  return (
    <div
      className={cn("relative", className)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setOpen(false);
          document.getElementById(id)?.focus();
        }
      }}
    >
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-label={value ? `${label}: ${displayValue}` : label}
        aria-expanded={open}
        aria-controls={`${id}-calendar`}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          "flex w-full items-center justify-between gap-2",
          "rounded-md border border-[var(--border)]",
          "bg-[var(--background)] px-2 py-2 text-sm",
          "text-[var(--foreground)]",
          "focus-visible:outline-none",
          "focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
          "disabled:cursor-not-allowed disabled:opacity-50"
        )}
      >
        <span>{displayValue}</span>
        <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={`${id}-calendar`}
          role="group"
          aria-label={label}
          className={cn(
            "mt-2 w-full rounded-lg border p-2",
            "border-[var(--border)]",
            "bg-[var(--card)] shadow-lg"
          )}
        >
          <div className="mb-3 flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous month"
              disabled={toDateStr(previousMonthEnd) < min}
              onClick={() => setMonth(previousMonth)}
              className="rounded p-1 hover:bg-[var(--control)] disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <select
              aria-label="Month"
              value={monthIndex}
              onChange={(event) =>
                setMonth(
                  new Date(Date.UTC(year, Number(event.target.value), 1))
                )
              }
              className="min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--control)] p-1 text-xs text-[var(--foreground)]"
            >
              {Array.from({ length: 12 }, (_, index) => {
                const start = new Date(Date.UTC(year, index, 1));
                const end = new Date(Date.UTC(year, index + 1, 0));

                return (
                  <option
                    key={index}
                    value={index}
                    disabled={toDateStr(start) > max || toDateStr(end) < min}
                  >
                    {monthFormatter.format(start)}
                  </option>
                );
              })}
            </select>

            <select
              aria-label="Year"
              value={year}
              onChange={(event) => {
                const nextYear = Number(event.target.value);
                const lower =
                  nextYear === minYear ? Number(min.slice(5, 7)) - 1 : 0;
                const upper =
                  nextYear === maxYear ? Number(max.slice(5, 7)) - 1 : 11;

                const nextIndex = Math.min(upper, Math.max(lower, monthIndex));

                setMonth(new Date(Date.UTC(nextYear, nextIndex, 1)));
              }}
              className="rounded border border-[var(--border)] bg-[var(--control)] p-1 text-xs text-[var(--foreground)]"
            >
              {years.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>

            <button
              type="button"
              aria-label="Next month"
              disabled={toDateStr(nextMonth) > max}
              onClick={() => setMonth(nextMonth)}
              className="rounded p-1 hover:bg-[var(--control)] disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {weekdays.map((day, index) => (
              <span
                key={index}
                className="py-1 text-[10px] font-medium text-[var(--muted-foreground)]"
              >
                {day}
              </span>
            ))}

            {Array.from({ length: firstDay }, (_, index) => (
              <span key={`empty-${index}`} />
            ))}

            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = index + 1;

              const date = toDateStr(new Date(Date.UTC(year, monthIndex, day)));

              const selected = date === value;
              const isToday = date === today;
              const unavailable = date < min || date > max;

              return (
                <button
                  key={date}
                  type="button"
                  disabled={unavailable}
                  aria-label={date}
                  aria-pressed={selected}
                  aria-current={isToday ? "date" : undefined}
                  onClick={() => selectDate(date)}
                  className={cn(
                    "flex aspect-square items-center justify-center",
                    "rounded-md text-xs transition-colors",
                    "focus-visible:outline-none",
                    "focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
                    "disabled:cursor-not-allowed disabled:opacity-30",
                    selected
                      ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                      : "text-[var(--foreground)] hover:bg-[var(--control)]",
                    isToday &&
                      !selected &&
                      "ring-1 ring-inset ring-[var(--accent)]"
                  )}
                >
                  {day}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
