import { THREE } from "../lib/libs";

/** 3D-Lab: the three numbers to move by, from a list, a vector, or one number along an axis */
export function toMoveVector(move: number | ArrayVector3 | THREE.Vector3, axis?: number): ArrayVector3 {
	if (typeof move == 'number') {
		let vector: ArrayVector3 = [0, 0, 0];
		vector[axis || 0] = move;
		return vector;
	}
	return move instanceof THREE.Vector3 ? move.toArray() as ArrayVector3 : move;
}
