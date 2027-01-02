import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isObject } from '../core/read';

/** One tool call that the stand-in asks the real agent program to make. */
export interface ToolCall {
  name: string;
  input: Record<string, unknown>;
}

export interface StandIn {
  url: string;
  /** What the program answered to each call, in order. */
  answers: string[];
  /** Everything the program sent, to search for things it should not send. */
  sent: () => string;
  /** Names of the tools it offered. */
  tools: () => string[];
  close(): Promise<void>;
}

type Json = Record<string, unknown>;
type Reply = (call: ToolCall | null, n: number) => { event: string; data: Json }[];
/** Finds the answer to the latest call in a request. */
type ReadAnswer = (body: Json) => string | null;

async function serve(
  route: string,
  calls: readonly ToolCall[],
  readAnswer: ReadAnswer,
  reply: Reply,
): Promise<StandIn> {
  const requests: string[] = [];
  const answers: string[] = [];
  let offered: string[] = [];
  let next = 0;

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const path = request.url?.split('?')[0] ?? '';
    const text = Buffer.concat(chunks).toString('utf8');
    const body: unknown = text.startsWith('{') ? JSON.parse(text) : null;
    if (!path.endsWith(route) || !isObject(body)) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{"data":[],"models":[],"input_tokens":1}');
      return;
    }
    const names = (Array.isArray(body.tools) ? body.tools : []).map((tool) =>
      isObject(tool) ? String(tool.name ?? tool.type) : '',
    );
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    let call: ToolCall | null = null;
    // A request without tools is a side question, such as a title
    if (names.length > 0) {
      requests.push(text);
      if (next === 0) offered = names;
      else if (next <= calls.length) answers.push(readAnswer(body) ?? '');
      call = calls[next++] ?? null;
    }
    for (const { event, data } of reply(call, next)) {
      response.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);
    }
    response.end();
  }

  const server = createServer((request, response) => {
    handle(request, response).catch(() => response.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    answers,
    sent: () => requests.join('\n'),
    tools: () => offered,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** Plays Anthropic's Messages API for Claude Code. */
export function claudeStandIn(calls: readonly ToolCall[]): Promise<StandIn> {
  return serve(
    '/v1/messages',
    calls,
    (body) => {
      const last = (body.messages as Json[]).at(-1);
      const results = Array.isArray(last?.content) ? (last.content as Json[]) : [];
      const result = results.find(({ type }) => type === 'tool_result');
      return result ? JSON.stringify(result.content) + (result.is_error ? ' [refused]' : '') : null;
    },
    (call, n) => [
      {
        event: 'message_start',
        data: {
          message: {
            id: `msg_${n}`, type: 'message', role: 'assistant', model: 'stand-in', content: [],
            stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 },
          },
        },
      },
      {
        event: 'content_block_start',
        data: {
          index: 0,
          content_block: call
            ? { type: 'tool_use', id: `toolu_${n}`, name: call.name, input: {} }
            : { type: 'text', text: '' },
        },
      },
      {
        event: 'content_block_delta',
        data: {
          index: 0,
          delta: call
            ? { type: 'input_json_delta', partial_json: JSON.stringify(call.input) }
            : { type: 'text_delta', text: 'done' },
        },
      },
      { event: 'content_block_stop', data: { index: 0 } },
      {
        event: 'message_delta',
        data: {
          delta: { stop_reason: call ? 'tool_use' : 'end_turn' },
          usage: { output_tokens: 1 },
        },
      },
      { event: 'message_stop', data: {} },
    ],
  );
}

/** Plays OpenAI's Responses API for Codex, and ends with a given answer. */
export function codexStandIn(calls: readonly ToolCall[], answer: unknown): Promise<StandIn> {
  return serve(
    '/v1/responses',
    calls,
    (body) => {
      const output = (body.input as Json[])
        .filter(({ type }) => type === 'function_call_output')
        .at(-1);
      return output ? JSON.stringify(output.output) : null;
    },
    (call, n) => [
      { event: 'response.created', data: { response: { id: `resp_${n}` } } },
      {
        event: 'response.output_item.done',
        data: {
          output_index: 0,
          item: call
            ? {
                type: 'function_call', id: `fc_${n}`, call_id: `call_${n}`,
                name: call.name, arguments: JSON.stringify(call.input),
              }
            : {
                type: 'message', id: `msg_${n}`, role: 'assistant',
                content: [{ type: 'output_text', text: JSON.stringify(answer) }],
              },
        },
      },
      {
        event: 'response.completed',
        data: {
          response: {
            id: `resp_${n}`,
            usage: {
              input_tokens: 1, input_tokens_details: null,
              output_tokens: 1, output_tokens_details: null, total_tokens: 2,
            },
          },
        },
      },
    ],
  );
}
