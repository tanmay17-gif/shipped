import { wholeDaysBetween } from './wrapped.js';

const customerId = (request) => String(request.customer || request.key).trim().toLowerCase();

/**
 * Demand-board health numbers. Pure: callers pass the clock.
 * `features`: [{ shipped, requests: [{ key, customer, createdAt }], notifiedKeys: [requestKey] }]
 */
export function computeBoardMetrics(features, now) {
  const shippedCustomers = new Set();
  const notifiedCustomers = new Set();
  const waitingCustomers = new Set();
  const waits = [];

  for (const feature of features) {
    const notified = new Set(feature.notifiedKeys ?? []);
    for (const request of feature.requests) {
      const id = customerId(request);
      if (feature.shipped) {
        shippedCustomers.add(id);
        if (notified.has(request.key)) notifiedCustomers.add(id);
      } else {
        waitingCustomers.add(id);
        const days = wholeDaysBetween(request.createdAt, now.toISOString());
        if (days !== null) waits.push(days);
      }
    }
  }

  return {
    loopClosedRate: shippedCustomers.size === 0 ? null : notifiedCustomers.size / shippedCustomers.size,
    customersWaiting: waitingCustomers.size,
    avgDaysWaiting: waits.length === 0 ? null : Math.round(waits.reduce((sum, days) => sum + days, 0) / waits.length),
    longestWaitDays: waits.length === 0 ? null : Math.max(...waits),
  };
}
