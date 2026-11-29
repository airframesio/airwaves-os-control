import { useEffect, useState } from "react";
import type { MessageDecoder } from "@airframes/acars-decoder";

export type DecodeResult = ReturnType<MessageDecoder["decode"]>;

type Decoder = { decode: (m: { label: string; sublabel?: string; text: string }) => DecodeResult };

// The decoder is only needed when someone opens a message, so it loads on
// first use instead of riding in the main bundle.
let decoderPromise: Promise<Decoder> | null = null;
function loadDecoder(): Promise<Decoder> {
  decoderPromise ??= import("@airframes/acars-decoder")
    .then((mod) => new mod.MessageDecoder())
    .catch((err) => {
      // Let the next message try again (a dropped connection, say).
      decoderPromise = null;
      throw err;
    });
  return decoderPromise;
}

export type AcarsDecodeState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; result: DecodeResult }
  | { status: "error"; error: string };

/** Decodes an ACARS label + text with acars-decoder-typescript, in the browser. */
export function useAcarsDecode(
  message: { label: string; sublabel?: string; text: string } | null | undefined,
): AcarsDecodeState {
  const [state, setState] = useState<AcarsDecodeState>({ status: "idle" });
  const label = message?.label;
  const sublabel = message?.sublabel;
  const text = message?.text;

  useEffect(() => {
    if (!label || text === undefined) {
      setState({ status: "idle" });
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    loadDecoder()
      .then((decoder) => {
        const result = decoder.decode({ label, sublabel, text });
        if (!cancelled) setState({ status: "done", result });
      })
      .catch((err) => {
        if (!cancelled) setState({ status: "error", error: String(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [label, sublabel, text]);

  return state;
}
