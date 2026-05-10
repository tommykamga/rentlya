import { vi } from "vitest";

type TextCall = { text: unknown; x?: unknown; y?: unknown; options?: unknown };

export function installJsPdfMock() {
  const calls: { text: TextCall[] } = { text: [] };

  class JsPdfMock {
    internal = {
      pageSize: {
        getWidth: () => 595.28,
        getHeight: () => 841.89,
      },
    };

    setTextColor() { return this; }
    setFillColor() { return this; }
    setDrawColor() { return this; }
    setLineWidth() { return this; }
    rect() { return this; }
    line() { return this; }
    addPage() { return this; }
    setFont() { return this; }
    setFontSize() { return this; }

    text(t: unknown, x?: unknown, y?: unknown, options?: unknown) {
      calls.text.push({ text: t, x, y, options });
      return this;
    }

    splitTextToSize(text: string) {
      // simplistic: keep as one line for tests
      return [text];
    }

    getTextDimensions(text: unknown) {
      const s = Array.isArray(text) ? text.join("\n") : String(text ?? "");
      return { h: Math.max(10, Math.ceil(s.length / 80) * 10), w: 100 };
    }

    output(_type: string) {
      // our tests only assert calls to text(), not the PDF content
      return new Blob(["pdf"]);
    }
  }

  vi.doMock("jspdf", () => ({
    __esModule: true,
    default: JsPdfMock,
    jsPDF: JsPdfMock,
  }));

  return {
    calls,
    flattenText(): string {
      return calls.text
        .map((c) => {
          if (Array.isArray(c.text)) return c.text.join("\n");
          return String(c.text ?? "");
        })
        .join("\n");
    },
  };
}

