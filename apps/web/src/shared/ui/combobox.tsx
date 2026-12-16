import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { Check } from "lucide-react";
import { cn } from "~/shared/utils";
import { Input } from "./input";

export const Combobox = ComboboxPrimitive.Root;

export function ComboboxInput(props: ComboboxPrimitive.Input.Props) {
  return <ComboboxPrimitive.Input render={<Input />} data-slot="combobox-input" {...props} />;
}

export function ComboboxContent(props: ComboboxPrimitive.List.Props) {
  return (
    <ComboboxPrimitive.Portal>
      <ComboboxPrimitive.Positioner sideOffset={6} align="start" className="isolate z-50">
        <ComboboxPrimitive.Popup
          data-slot="combobox-content"
          className="w-(--anchor-width) max-w-(--available-width) overflow-hidden rounded-3xl bg-popover text-popover-foreground shadow-lg ring-1 ring-foreground/10"
        >
          <ComboboxPrimitive.List
            data-slot="combobox-list"
            className="max-h-[min(--spacing(60),var(--available-height))] overflow-y-auto overscroll-contain p-1.5 empty:hidden"
            {...props}
          />
        </ComboboxPrimitive.Popup>
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
  );
}

export function ComboboxItem({ className, children, ...props }: ComboboxPrimitive.Item.Props) {
  return (
    <ComboboxPrimitive.Item
      data-slot="combobox-item"
      className={cn(
        "relative flex w-full cursor-default items-center rounded-2xl py-2 pr-8 pl-3 text-sm font-medium wrap-anywhere outline-hidden data-highlighted:bg-muted",
        className,
      )}
      {...props}
    >
      {children}
      <ComboboxPrimitive.ItemIndicator className="pointer-events-none absolute right-2">
        <Check aria-hidden="true" className="size-4" />
      </ComboboxPrimitive.ItemIndicator>
    </ComboboxPrimitive.Item>
  );
}
