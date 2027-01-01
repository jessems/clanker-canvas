import { arrangeNotes } from './arrangeNotes.js';
import { getBoard } from './getBoard.js';
import { mutateNotes } from './mutateNotes.js';
import { setBoard } from './setBoard.js';
import { setWalkthrough } from './setWalkthrough.js';

/** Tools that work on one board. Both the hosted and the local server offer all of them. */
export const boardTools = [getBoard, setBoard, mutateNotes, arrangeNotes, setWalkthrough];
