export type FaceKey = 'north' | 'south' | 'east' | 'west' | 'up' | 'down';
export const FACES: FaceKey[] = ['north', 'south', 'east', 'west', 'up', 'down'];

/** What a message is about. Uuids of nodes; a node listed in `faces` is targeted by face only. */
export interface Target {
	nodes: string[]
	faces: Record<string, FaceKey[]>
	/** Parents of the nodes when the message was sent (null: top level). Tells where a replacement goes once the node is deleted. */
	beside?: (string | null)[]
	/** In an interface: the only pixels of one picture that may change */
	area?: Area
	/** In a model: the only pixels of a texture that may change */
	pixels?: Pixels
	/** In a model: the only keys of an animation that may change */
	keys?: Keys
}
export interface Pixels { texture: string, boxes: [number, number, number, number][] }
/** For each group and channel, the selected keys. `gap`: where they were, once a script left none. */
export interface Keys { animation: string, tracks: { group: string, channel: string, ids: string[], gap?: [number, number] }[] }
export interface Area { sheet: 'background' | 'frame' | 'gui', boxes: [number, number, number, number][] }

export type ToolContent =
	| { type: 'text', text: string }
	| { type: 'image', data: string, mimeType: string };
export interface ToolResult {
	content: ToolContent[]
	isError?: boolean
}
export interface ToolDef {
	name: string
	description: string
	inputSchema: object
}
/** An object, as the schema of a tool describes it */
export const objectSchema = (properties: object, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });

/** Tokens of one message */
export interface Usage { written: number, read: number, cached: number }

export type AiEvent =
	| { type: 'session', id: string }
	| { type: 'text', delta: string }
	/** Claude started writing a call; it can take a while */
	| { type: 'preparing', name: string }
	| { type: 'tool', name: string, input: any }
	| { type: 'done', ok: boolean, stopped: boolean, error?: string, usage?: Usage }
	| { type: 'unavailable', reason: 'missing' | 'logged_out' | 'crashed', detail: string };
