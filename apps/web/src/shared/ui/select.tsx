import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "~/shared/utils";

type SelectOption<Value extends string> = { value: Value; label: string; disabled?: boolean };

export function Select<Value extends string>({
  className,
  disabled,
  name,
  onValueChange,
  options,
  value,
  ...triggerProps
}: Omit<SelectPrimitive.Trigger.Props, "children" | "className" | "value"> & {
  className?: string;
  name?: string;
  options: readonly SelectOption<Value>[];
  value: Value;
  onValueChange: (value: Value) => void;
}) {
  return (
    <SelectPrimitive.Root
      name={name}
      disabled={disabled}
      items={options}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
    >
      <SelectPrimitive.Trigger
        data-slot="select-trigger"
        className={cn(
          "flex h-9 w-full min-w-0 items-center justify-between gap-1.5 rounded-3xl border border-transparent bg-input/50 px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20",
          className,
        )}
        {...triggerProps}
      >
        <SelectPrimitive.Value data-slot="select-value" className="min-w-0 flex-1 truncate text-left" />
        <SelectPrimitive.Icon render={<ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />} />
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner sideOffset={4} align="start" alignItemWithTrigger={false} className="isolate z-50">
          <SelectPrimitive.Popup
            data-slot="select-content"
            className="max-h-(--available-height) w-(--anchor-width) min-w-20 max-w-(--available-width) overflow-x-hidden overflow-y-auto rounded-3xl bg-popover text-popover-foreground shadow-lg ring-1 ring-foreground/10"
          >
            <SelectPrimitive.ScrollUpArrow className="flex justify-center bg-popover py-1">
              <ChevronUp aria-hidden="true" className="size-4" />
            </SelectPrimitive.ScrollUpArrow>
            <SelectPrimitive.List className="p-1.5">
              {options.map(({ value, label, disabled }) => (
                <SelectPrimitive.Item
                  key={value}
                  value={value}
                  disabled={disabled}
                  data-slot="select-item"
                  className="relative flex cursor-default items-center rounded-2xl py-2 pr-8 pl-3 text-sm font-medium outline-hidden select-none data-disabled:opacity-50 data-highlighted:bg-muted"
                >
                  <SelectPrimitive.ItemText className="min-w-0 wrap-anywhere">{label}</SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className="pointer-events-none absolute right-2">
                    <Check aria-hidden="true" className="size-4" />
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.List>
            <SelectPrimitive.ScrollDownArrow className="flex justify-center bg-popover py-1">
              <ChevronDown aria-hidden="true" className="size-4" />
            </SelectPrimitive.ScrollDownArrow>
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
