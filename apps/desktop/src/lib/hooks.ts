import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, request } from "./api.js";

export function useGet<T = any>(key: string[], path: string | null, opts: { enabled?: boolean; refetchInterval?: number } = {}) {
  return useQuery<T>({
    queryKey: key,
    queryFn: () => api<T>(path!),
    enabled: !!path && opts.enabled !== false,
    refetchInterval: opts.refetchInterval,
    retry: 1,
    staleTime: 10_000,
  });
}

export function useSend<T = any>() {
  const qc = useQueryClient();
  return useMutation<T, Error, { path: string; method?: string; body?: unknown }>({
    mutationFn: ({ path, method, body }) => api<T>(path, { method, body }),
    onSuccess: () => { void qc.invalidateQueries(); },
  });
}

export async function rawRequest(path: string, method = "GET", body?: unknown) {
  return request(path, { method, body });
}
