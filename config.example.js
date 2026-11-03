// Copy to config.js (git-ignored) and edit. Tunables (window size, budget, RPC URL) live in wrangler vars.
export default {
  // Contract to index. Use the CHECKSUMMED address: Quai's RPC rejects lowercase. Quai addresses start 0x00.
  address: '0x0000000000000000000000000000000000000000',

  // First block to scan on a fresh database (the contract's deploy block, or a little before).
  startBlock: 1,

  // Event fragments in standard JSON-ABI form. Only these events are fetched and decoded.
  // Supported types: address, bool, uintN, intN, bytesN, string, bytes.
  abi: [
    {
      type: 'event',
      name: 'Transfer',
      inputs: [
        { name: 'from', type: 'address', indexed: true },
        { name: 'to', type: 'address', indexed: true },
        { name: 'value', type: 'uint256', indexed: false },
      ],
    },
  ],

  // Optional: also write decoded events into your own table (create it first, see schema.sql).
  // tables: [{ event: 'Transfer', table: 'transfers', columns: { from: 'from_addr', to: 'to_addr', value: 'value' } }],
  tables: [],
};
