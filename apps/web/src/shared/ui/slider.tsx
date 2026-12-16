import { Slider as SliderPrimitive } from "@base-ui/react/slider";

export function Slider({
  label,
  getAriaValueText,
  ...props
}: SliderPrimitive.Root.Props<number> & {
  label: string;
  getAriaValueText?: SliderPrimitive.Thumb.Props["getAriaValueText"];
}) {
  return (
    <SliderPrimitive.Root data-slot="slider" thumbAlignment="edge" {...props}>
      <SliderPrimitive.Control className="relative flex h-9 w-full touch-none items-center select-none data-disabled:opacity-50">
        <SliderPrimitive.Track data-slot="slider-track" className="h-2 w-full overflow-hidden rounded-full bg-input/90">
          <SliderPrimitive.Indicator data-slot="slider-range" className="h-full bg-primary" />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          data-slot="slider-thumb"
          aria-labelledby={label}
          getAriaValueText={getAriaValueText}
          className="block h-4 w-6 rounded-full bg-white shadow-md ring-1 ring-black/10 outline-hidden hover:ring-4 hover:ring-ring/30 focus-within:ring-4 focus-within:ring-ring/30"
        />
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  );
}
