export type NamedRef = {
  _id?: string;
  name?: string;
  code?: string;
};

export type PopulatedRef<T extends NamedRef = NamedRef> =
  | string
  | T
  | null
  | undefined;

export function getRefId(ref: PopulatedRef): string {
  if (!ref) return "";
  return typeof ref === "string" ? ref : ref._id ?? "";
}

export function getRefName(ref: PopulatedRef, fallback = ""): string {
  if (!ref) return fallback;
  return typeof ref === "string" ? ref : ref.name ?? fallback;
}

export function getApiErrorMessage(
  err: unknown,
  fallback = "Đã có lỗi xảy ra",
): string {
  if (typeof err === "object" && err !== null) {
    if ("response" in err) {
      const resp = (err as { response?: unknown }).response;
      if (typeof resp === "object" && resp !== null && "data" in resp) {
        const data = (resp as { data?: unknown }).data;
        if (typeof data === "object" && data !== null && "message" in data) {
          const msg = (data as { message?: unknown }).message;
          if (Array.isArray(msg) && msg.length > 0) return String(msg[0]);
          if (typeof msg === "string" && msg.trim()) return msg;
        }
      }
    }
    if (
      "message" in err &&
      typeof (err as { message?: unknown }).message === "string"
    ) {
      return (err as { message: string }).message;
    }
  }
  return fallback;
}

export function getApiErrorStatus(err: unknown): number | undefined {
  if (typeof err === "object" && err !== null && "response" in err) {
    const resp = (err as { response?: unknown }).response;
    if (typeof resp === "object" && resp !== null && "status" in resp) {
      const status = (resp as { status?: unknown }).status;
      if (typeof status === "number") return status;
    }
  }
  return undefined;
}
