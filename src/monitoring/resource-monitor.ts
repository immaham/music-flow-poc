import { performance } from "node:perf_hooks";

interface ResourceMonitorOptions {
  intervalMs: number;
  getActiveStreamCount: () => number;
}

function toMiB(bytes: number): number {
  return Number((bytes / 1024 / 1024).toFixed(2));
}

export function startResourceMonitor(
  options: ResourceMonitorOptions,
): () => void {
  const { intervalMs, getActiveStreamCount } = options;

  let previousCpu = process.cpuUsage();
  let previousTime = performance.now();

  function sample(): void {
    const now = performance.now();
    const currentCpu = process.cpuUsage();
    const memory = process.memoryUsage();

    const elapsedMs = now - previousTime;

    const userCpu = currentCpu.user - previousCpu.user;
    const systemCpu = currentCpu.system - previousCpu.system;

    const cpuPercent =
      elapsedMs > 0 ? ((userCpu + systemCpu) / (elapsedMs * 1000)) * 100 : 0;

    previousCpu = currentCpu;
    previousTime = now;

    console.log(
      "[ResourceMonitor]",
      JSON.stringify({
        timestamp: new Date().toISOString(),
        pid: process.pid,
        uptimeSeconds: Math.round(process.uptime()),
        activeStreams: getActiveStreamCount(),
        rssMiB: toMiB(memory.rss),
        heapTotalMiB: toMiB(memory.heapTotal),
        heapUsedMiB: toMiB(memory.heapUsed),
        externalMiB: toMiB(memory.external),
        arrayBuffersMiB: toMiB(memory.arrayBuffers),
        cpuPercent: Number(cpuPercent.toFixed(2)),
      }),
    );
  }

  const timer = setInterval(sample, intervalMs);

  timer.unref();

  return () => {
    clearInterval(timer);
  };
}
