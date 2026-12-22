/** 3D-Lab: everything that connects the editor to Claude starts here. */
import { AiEdit } from './ai_edit.ts';
import { Chat } from './chat.ts';
import { Conversations } from './conversations.ts';
import { resetSandbox } from './studio/sandbox.ts';
import { TOOLS, runTool } from './tools.ts';
import { Turn } from './turn.ts';

Object.assign(window, { Lab: { AiEdit, TOOLS, runTool, Turn, Conversations, Chat, resetSandbox } });
