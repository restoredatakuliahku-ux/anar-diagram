import {
  routeBatch,
  type WorkerRouteRequest,
  type WorkerRouteResponse,
} from '@/engine/router/orthogonalRouter';

self.onmessage = (event: MessageEvent<WorkerRouteRequest>) => {
  const response: WorkerRouteResponse = routeBatch(event.data);
  self.postMessage(response);
};
