# Exercise 1 · MCP Server

## Project Overview

This project implements a Model Context Protocol (MCP) server using JavaScript and Node.js.

The server communicates using JSON-RPC 2.0 over standard input and standard output (stdio).

It allows an AI assistant to retrieve information about the Web Development course lectures using tools.

The implementation includes:
- MCP initialization and protocol handling
- Tool discovery using `tools/list`
- Tool execution using `tools/call`
- Error handling for invalid lectures and unknown methods
- Reading lecture information from `lectures.json`

## Project Files

| File | Description |
|---|---|
| `server.js` | The MCP server implementation |
| `lectures.json` | Contains lecture numbers, titles, and topics |
| `check.mjs` | Automated MCP server tests |
| `messages.jsonl` | Test messages for the MCP protocol |
| `README.md` | Project documentation |

## Requirements

- Windows, Linux, or macOS
- Node.js
- npm

The server was developed and tested on Windows using Node.js v26.13.1.

## How to Start It

Open PowerShell or a terminal in the root directory of the project.

Start the MCP server:

```bash
npm run mcp
```

Alternatively, start it directly:

```bash
node mcp-server/server.js
```

The server waits for incoming JSON-RPC messages on standard input.

To stop the server, press `Ctrl + C`.

### Running the Tests

From the project root directory, run:

```bash
node mcp-server/check.mjs -- node mcp-server/server.js
```

Test result:

**12/12 checks passed.**

The npm-based checker encountered Windows process-spawning errors, but the direct Node.js command successfully completed all 12 checks.

## The Two Tools

### Tool 1: find_lecture

This tool retrieves lecture information using a lecture number.

**Input:**

```json
{
  "number": 5
}
```

**Output:**

```text
Lecture 5: What the agent built, part 1. Topics: HTTP, REST vs GraphQL, data modeling, ORM, layers
```

If the requested lecture does not exist, the tool returns a readable message with `isError: true`.

### Tool 2: search_lectures

This is my custom MCP tool. It searches the local `lectures.json` file for lectures whose titles or topics contain a specified keyword.

The search is case-insensitive and can return multiple matching lectures.

**Example input:**

```json
{
  "keyword": "HTTP"
}
```

**Output:**

The tool returns the lecture numbers, titles, and topics matching the keyword.

If no lectures match, it returns a readable message explaining that no results were found.

The tool also validates its input and returns a JSON-RPC error if the keyword is missing or invalid.

## Session Transcript

The following manual session was performed using PowerShell.

The server was started with:

```bash
node mcp-server/server.js
```

### 1. Initialize

**Request:**

```json
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"me","version":"1.0.0"}}}
```

**Response:**

```json
{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-11-25","capabilities":{"tools":{}},"serverInfo":{"name":"lectures","version":"0.1.0"}}}
```

The server successfully completed the initialization handshake.

### 2. Initialization Notification

**Request:**

```json
{"jsonrpc":"2.0","method":"notifications/initialized"}
```

**Response:**

No response.

This is expected because JSON-RPC notifications do not require a reply.

### 3. List Available Tools

**Request:**

```json
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
```

**Response:**

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "result": {
    "tools": [
      {
        "name": "find_lecture",
        "description": "Return the title and topics of one course lecture by its number, 1 to 12. Use it when asked what a lecture covers.",
        "inputSchema": {
          "type": "object",
          "properties": {
            "number": {
              "type": "integer",
              "description": "Lecture number, 1 to 12"
            }
          },
          "required": ["number"]
        }
      },
      {
        "name": "list_lectures",
        "description": "List the number and title of every course lecture. Use it when asked what the course covers.",
        "inputSchema": {
          "type": "object",
          "properties": {}
        }
      }
    ]
  }
}
```

The server successfully returned both available tools.

This transcript was recorded early in Exercise 1. The second tool was later renamed from `list_lectures` to `search_lectures` (see "The Two Tools" above), and the project's five club tools were added in Exercise 2 and later, so today's `tools/list` answer has more entries.

### 4. Successful Tool Call

**Request:**

```json
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"find_lecture","arguments":{"number":5}}}
```

**Response:**

```json
{"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"Lecture 5: What the agent built, part 1. Topics: HTTP, REST vs GraphQL, data modeling, ORM, layers"}],"isError":false}}
```

The tool successfully retrieved lecture information from the local JSON file.

### 5. Invalid Lecture

**Request:**

```json
{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"find_lecture","arguments":{"number":99}}}
```

**Response:**

```json
{"jsonrpc":"2.0","id":4,"result":{"content":[{"type":"text","text":"There is no lecture 99. The course has lectures 1 to 12."}],"isError":true}}
```

The server handled an invalid lecture number without crashing.

## Error Handling

The server handles different types of errors:

| Situation | Behavior |
|---|---|
| Valid lecture number | Returns lecture details |
| Invalid lecture number | Returns `isError: true` |
| Unknown tool | JSON-RPC error `-32602` |
| Unknown method | JSON-RPC error `-32601` |
| Initialization notification | No response |

The server uses `process.stdout.write()` for protocol messages and `console.error()` for debugging output.

This separation ensures that debugging messages do not interfere with MCP communication.

## The Description Experiment

**Status: done on 13 December 2026, one run for each description.**

I compared two descriptions of the `find_lecture` tool while asking Gemini CLI the same question both times: "What does lecture 7 cover?" I did not name the tool in the question.

Original description:

```text
Return the title and topics of one course lecture by its number, 1 to 12. Use it when asked what a lecture covers.
```

Modified description:

```text
Look up information from the course.
```

The three required observations:

1. **What changed:** I changed only the description of `find_lecture` in `mcp-server/lectures.js`, from the long one above to "Look up information from the course." Nothing else changed, and I put the original back afterwards.
2. **Whether Gemini chose differently:** With both descriptions Gemini called `find_lecture(number: 7)` and gave the same answer. With the vague description it also made a second tool call and read `mcp-server/lectures.json` directly. The run used 2 tool calls instead of 1 and about 58,000 input tokens instead of about 45,500 (the token numbers are in `USAGE.md`).
3. **Why I think so:** The name `find_lecture` and the `number` parameter still pointed at the right tool, so the vague description did not stop Gemini from choosing it. The extra file read may be because the vague description told it less about what the tool returns, so it checked the data itself. I ran each version only once and Gemini's answers vary, so I cannot be sure the description caused the extra step.

## Conclusion

The MCP server was implemented using JavaScript and Node.js without an external MCP SDK.

It successfully communicates using JSON-RPC 2.0 over standard input and output.

The server provides two tools for accessing lecture information stored in a local JSON file.

Manual testing confirmed that initialization, tool discovery, successful tool calls, and tool errors work correctly.

The automated checker reported **12/12 checks passed**.

The Gemini CLI description experiment is described above.
