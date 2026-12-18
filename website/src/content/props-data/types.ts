export interface PropRow {
  name: string;
  type: string;
  default: string;
  description: string;
}

/** A row of a table with a label and one line of text per column. */
export interface FactRow {
  label: string;
  cells: string[];
}
