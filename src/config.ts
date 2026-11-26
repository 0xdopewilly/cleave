// Network endpoints for Mutual's Node scripts.
// Adapted from midnight-examples/examples/hello-world/src/config.ts.
// Copyright (C) Midnight Foundation. Modifications for Mutual.
// SPDX-License-Identifier: Apache-2.0
// Licensed under the Apache License, Version 2.0 (the "License"); you may not
// use this file except in compliance with the License. You may obtain a copy at
// https://www.apache.org/licenses/LICENSE-2.0

export type NetworkConfig = {
  networkId: string;
  indexer: string;
  indexerWS: string;
  node: string;
  nodeWS: string;
  proofServer: string;
  // The faucet's web page, for a human to fund a wallet. It is not an API.
  faucet: string;
};

export const LOCAL_CONFIG: NetworkConfig = {
  networkId: 'undeployed',
  indexer: 'http://127.0.0.1:8088/api/v4/graphql',
  indexerWS: 'ws://127.0.0.1:8088/api/v4/graphql/ws',
  node: 'http://127.0.0.1:9944',
  nodeWS: 'ws://127.0.0.1:9944',
  proofServer: process.env['MIDNIGHT_PROOF_SERVER'] ?? 'http://127.0.0.1:6300',
  faucet: '',
};

export const PREVIEW_CONFIG: NetworkConfig = {
  networkId: 'preview',
  indexer: 'https://indexer.preview.midnight.network/api/v4/graphql',
  indexerWS: 'wss://indexer.preview.midnight.network/api/v4/graphql/ws',
  node: 'https://rpc.preview.midnight.network',
  nodeWS: 'wss://rpc.preview.midnight.network',
  proofServer: process.env['MIDNIGHT_PROOF_SERVER'] ?? 'http://127.0.0.1:6300',
  faucet: 'https://faucet.preview.midnight.network/',
};

export function getConfig(network = process.env['MIDNIGHT_NETWORK'] ?? 'preview'): NetworkConfig {
  if (network === 'preview') return PREVIEW_CONFIG;
  if (network === 'local') return LOCAL_CONFIG;
  throw new Error(`Unknown network: ${network}. Supported: 'preview', 'local'.`);
}
