/** 3D-Lab: everything that connects the editor to Claude starts here. */
import { AiEdit } from './ai_edit.ts';
import { TOOLS, runTool } from './tools.ts';

Object.assign(window, { Lab: { AiEdit, TOOLS, runTool } });
