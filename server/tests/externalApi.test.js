import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import externalApiRoutes from '../routes/externalApi.js';
import { jwtConfig } from '../config.js';

const httpFetch = global.fetch;

async function request(app, path, token) {
  const server = app.listen(0);
  const { port } = server.address();

  try {
    return await httpFetch(`http://127.0.0.1:${port}${path}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

describe('External API routes', () => {
  afterEach(() => {
    global.fetch = httpFetch;
  });

  it('reports an APIClub server failure as 502 and preserves its request ID', async () => {
    mongoose.set('bufferTimeoutMS', 25);
    global.fetch = async (url) => {
      if (String(url).startsWith('https://prod.apiclub.in/')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            code: 500,
            status: 'error',
            message: 'Something went wrong! Please try again later.',
            request_id: 'test-request-id',
            response: null
          })
        };
      }
      return httpFetch(url);
    };

    const app = express();
    app.use('/api/external', externalApiRoutes);
    const token = jwt.sign({ userId: '507f1f77bcf86cd799439011' }, jwtConfig.secret);
    const response = await request(app, '/api/external/vehicle/DL1TEST1234', token);
    const body = await response.json();

    assert.equal(response.status, 502);
    assert.equal(body.externalResponse.request_id, 'test-request-id');
  });
});
