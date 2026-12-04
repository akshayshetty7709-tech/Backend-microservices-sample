// Calls employee-service over the internal Docker network.
function createEmployeeClient(baseUrl) {
  return {
    async get(id) {
      const res = await fetch(`${baseUrl}/api/employees/${id}`, { signal: AbortSignal.timeout(3000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`employee-service responded ${res.status}`);
      return res.json();
    },
  };
}

module.exports = { createEmployeeClient };
