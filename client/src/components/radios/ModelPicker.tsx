import { Loader2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useSdrModels, useSetSdrModel } from "@/hooks/useAirwavesApi";
import { useToast } from "@/hooks/use-toast";
import type { SdrModel } from "@/lib/api";
import { cn } from "@/lib/utils";

/** Catalog models sharing this USB id (Airspy Mini and R2, for one). */
export function modelsForUsb(models: SdrModel[] | undefined, vendorId: number, productId: number): SdrModel[] {
  return (models ?? []).filter((m) =>
    m.usb.some(([v, p]) => parseInt(v, 16) === vendorId && parseInt(p, 16) === productId),
  );
}

/**
 * The radio's model. Where USB can't tell apart models that run at different
 * rates (an Airspy R2 looks exactly like a Mini) it's a select: the manager
 * keeps the pick by serial and plans sample rates and capture width from it.
 */
export default function ModelPicker({
  radioId,
  vendorId,
  productId,
  model,
  disabled,
  choiceOnly,
  className,
}: {
  radioId: string;
  vendorId: number;
  productId: number;
  /** Model id the manager reports for the radio. */
  model?: string | null;
  disabled?: boolean;
  /** Show nothing when there's no choice to make. */
  choiceOnly?: boolean;
  className?: string;
}) {
  const catalog = useSdrModels();
  const setModel = useSetSdrModel();
  const { toast } = useToast();
  const options = modelsForUsb(catalog.data?.models, vendorId, productId);
  const current = options.find((m) => m.id === model);

  // RTL-SDR models share a USB id too, but run at the same rates; only offer
  // a choice where it changes what the radio can capture.
  if (new Set(options.map((m) => m.max_rate_msps)).size < 2) {
    if (choiceOnly) return null;
    const name = current?.name ?? catalog.data?.models.find((m) => m.id === model)?.name;
    return name ? <span className={cn("font-medium", className)}>{name}</span> : null;
  }

  return (
    <div className={cn("flex items-center gap-2", className)}>
      {setModel.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      <Select
        value={current?.id ?? ""}
        disabled={disabled || setModel.isPending}
        onValueChange={(id) =>
          setModel.mutate(
            { id: radioId, model: id },
            {
              onError: (e: Error) =>
                toast({
                  title: "Couldn't change the model",
                  description: /not found|404/i.test(e.message)
                    ? "This device's software can't save a model yet. Update Airwaves OS, or put the model in the radio's name."
                    : e.message,
                  variant: "destructive",
                }),
            },
          )
        }
      >
        <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Model">
          <SelectValue placeholder="Pick a model" />
        </SelectTrigger>
        <SelectContent>
          {options.map((m) => (
            <SelectItem key={m.id} value={m.id} className="text-xs">
              {m.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
