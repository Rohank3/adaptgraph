import type { ConceptEdge, ConceptNode, CourseMetadata, Question } from "./types";

export interface MockQuestionEntry {
  question: Question;
  correctOptionId?: string;
  expectedAnswer?: string;
  acceptedAnswers?: string[];
  solutionExplanation: string;
}

export const MOCK_DS_COURSE: CourseMetadata = {
  slug: "ds",
  title: "Data Structures",
  version: "1.0.0",
  description:
    "Full-semester engineering Data Structures curriculum mapped across 20 prerequisite-linked concepts and 6 Course Outcomes.",
  default_code_language: "cpp17",
  bkt_defaults: {
    p_init: 0.3,
    p_transit: 0.1,
    p_guess: 0.2,
    p_slip: 0.1,
  },
  thresholds: {
    weak_below: 0.6,
    mastered_at: 0.8,
  },
  course_outcomes: [
    {
      code: "CO1",
      description:
        "Apply programming fundamentals, iteration, recursion, and asymptotic complexity to analyze algorithms.",
    },
    {
      code: "CO2",
      description:
        "Implement linear structures, string operations, and searching techniques including linear and binary search.",
    },
    {
      code: "CO3",
      description:
        "Design and compare sorting algorithms alongside stack, queue, and linked list abstract data types.",
    },
    {
      code: "CO4",
      description:
        "Apply hashing schemes and binary tree traversals to organize and retrieve structured data.",
    },
    {
      code: "CO5",
      description:
        "Use ordered, balanced, heap, and prefix tree structures (BST, AVL, Heaps, Tries) for efficient queries.",
    },
    {
      code: "CO6",
      description:
        "Model relational problems as graphs and execute BFS and DFS traversals across representations.",
    },
  ],
};

export const MOCK_DS_NODES: ConceptNode[] = [
  {
    concept_id: "prog_basics",
    title: "Programming Basics",
    description: "Variables, data types, conditionals, functions, parameter passing, and pointers in C/C++.",
    tier: 0,
    co_ids: ["CO1"],
    study_note_md:
      "Pass-by-value copies the argument, while pass-by-pointer or pass-by-reference modifies the caller's variable directly.",
  },
  {
    concept_id: "loops_iteration",
    title: "Loops and Iteration",
    description: "For, while, and nested loop invariants, termination conditions, and iteration counts.",
    tier: 1,
    co_ids: ["CO1"],
    study_note_md:
      "Track the loop invariant before and after each iteration. Watch off-by-one boundaries (`< n` vs `<= n`).",
  },
  {
    concept_id: "recursion",
    title: "Recursion",
    description: "Base cases, recursive calls, call stack frames, and recurrence tracing.",
    tier: 1,
    co_ids: ["CO1", "CO2"],
    study_note_md:
      "Every recursive function needs a reachable base case and a strictly smaller subproblem so the call stack unwinds.",
  },
  {
    concept_id: "arrays_indexing",
    title: "Arrays and Indexing",
    description: "Contiguous memory layout, 0-based indexing, address calculation, bounds, and 2D arrays.",
    tier: 1,
    co_ids: ["CO1", "CO2"],
    study_note_md:
      "In C/C++, `a[i]` is stored at `base + i * sizeof(T)`. Valid indices for an array of length `n` run from `0` to `n - 1`.",
  },
  {
    concept_id: "strings",
    title: "Strings and Manipulation",
    description: "Null-terminated char arrays, std::string operations, prefix matching, and palindrome checks.",
    tier: 1,
    co_ids: ["CO2"],
    study_note_md:
      "C strings require space for the trailing `'\\0'` sentinel byte; `strlen` counts characters before `'\\0'`.",
  },
  {
    concept_id: "complexity_basics",
    title: "Asymptotic Complexity",
    description: "Big-O, Omega, and Theta bounds for time and auxiliary space across loops and recurrences.",
    tier: 2,
    co_ids: ["CO1"],
    study_note_md:
      "Halving the problem size each iteration yields `O(log n)`; nested dependent loops over `n` elements yield `O(n^2)`.",
  },
  {
    concept_id: "linear_search",
    title: "Linear Search",
    description: "Sequential scan over unsorted arrays, best/average/worst case comparisons, and sentinel search.",
    tier: 2,
    co_ids: ["CO2"],
    study_note_md:
      "Linear search checks indices `0` through `n - 1` sequentially, taking `O(1)` best case and `O(n)` worst case.",
  },
  {
    concept_id: "linked_lists",
    title: "Linked Lists",
    description: "Singly, doubly, and circular node structures, pointer rewiring, insertion, deletion, and reversal.",
    tier: 2,
    co_ids: ["CO2", "CO3"],
    study_note_md:
      "Update `newNode->next` before reassigning the predecessor's `next` pointer so the rest of the list is not lost.",
  },
  {
    concept_id: "binary_search",
    title: "Binary Search",
    description: "Divide-and-conquer search on sorted arrays, midpoint overflow safety, and boundary invariants.",
    tier: 3,
    co_ids: ["CO2"],
    study_note_md:
      "Compute `mid = low + (high - low) / 2` to avoid signed integer overflow and verify `low <= high` termination.",
  },
  {
    concept_id: "sorting_basics",
    title: "Basic Sorting",
    description: "Bubble, selection, and insertion sort mechanics, stability, swap counts, and adaptive behavior.",
    tier: 3,
    co_ids: ["CO3"],
    study_note_md:
      "Insertion sort runs in `O(n)` on already-sorted inputs, whereas selection sort always performs `O(n^2)` comparisons.",
  },
  {
    concept_id: "stacks_queues",
    title: "Stacks and Queues",
    description: "LIFO and FIFO ADTs, array/linked implementations, circular queues, and expression parsing.",
    tier: 3,
    co_ids: ["CO3"],
    study_note_md:
      "Circular queues advance indices modulo `capacity`: `(rear + 1) % capacity`.",
  },
  {
    concept_id: "hashing",
    title: "Hashing and Hash Tables",
    description: "Hash functions, load factor, collision resolution via chaining and open addressing, and lookup bounds.",
    tier: 3,
    co_ids: ["CO4"],
    study_note_md:
      "Keep load factor `alpha = n / m` bounded to maintain `O(1)` expected lookup under uniform hashing.",
  },
  {
    concept_id: "sorting_advanced",
    title: "Divide-and-Conquer Sorting",
    description: "Merge sort and quicksort partitioning, recursion trees, pivot sensitivity, and space tradeoffs.",
    tier: 4,
    co_ids: ["CO3"],
    study_note_md:
      "Merge sort guarantees `O(n log n)` worst-case time with `O(n)` extra space; quicksort runs `O(n log n)` expected in-place.",
  },
  {
    concept_id: "trees_binary",
    title: "Binary Trees and Traversals",
    description: "Rooted tree terminology, height and node counts, and preorder, inorder, postorder, and level-order traversals.",
    tier: 4,
    co_ids: ["CO4"],
    study_note_md:
      "Preorder visits `root -> left -> right`; inorder visits `left -> root -> right`; postorder visits `left -> right -> root`.",
  },
  {
    concept_id: "bst",
    title: "Binary Search Trees",
    description: "Ordering invariant, search, insert, delete cases, inorder sorted output, and skewed degeneration.",
    tier: 5,
    co_ids: ["CO4", "CO5"],
    study_note_md:
      "Every node in the left subtree is smaller than the root, and every node in the right subtree is larger.",
  },
  {
    concept_id: "heaps_priority_queues",
    title: "Heaps and Priority Queues",
    description: "Complete binary heap array indexing, sift-up/sift-down, build-heap complexity, and heap sort.",
    tier: 5,
    co_ids: ["CO5"],
    study_note_md:
      "For a 0-indexed array heap, children of `i` sit at `2*i + 1` and `2*i + 2`, and parent sits at `(i - 1) / 2`.",
  },
  {
    concept_id: "tries",
    title: "Tries (Prefix Trees)",
    description: "Character-indexed prefix nodes, insert/search/prefix queries, end-of-word markers, and memory cost.",
    tier: 5,
    co_ids: ["CO5"],
    study_note_md:
      "Trie lookup time `O(L)` depends on key length `L` rather than the number of stored words.",
  },
  {
    concept_id: "graphs_representations",
    title: "Graph Representations",
    description: "Directed/undirected and weighted graphs stored as adjacency matrices, adjacency lists, and edge lists.",
    tier: 5,
    co_ids: ["CO6"],
    study_note_md:
      "Adjacency lists take `O(V + E)` space and suit sparse graphs; adjacency matrices take `O(V^2)` space for `O(1)` edge checks.",
  },
  {
    concept_id: "avl_balanced_trees",
    title: "AVL and Balanced Trees",
    description: "Balance factor invariant, LL/RR/LR/RL rotations, height bounds, and guaranteed O(log n) operations.",
    tier: 6,
    co_ids: ["CO5"],
    study_note_md:
      "Every AVL node maintains `|height(left) - height(right)| <= 1` via single or double rotations.",
  },
  {
    concept_id: "graph_traversals_bfs_dfs",
    title: "Graph Traversals (BFS and DFS)",
    description: "Queue-driven BFS, stack/recursive DFS, visited tracking, cycle detection, and connected components.",
    tier: 6,
    co_ids: ["CO6"],
    study_note_md:
      "Mark vertices visited when enqueuing in BFS to avoid duplicate queue entries in cyclic graphs.",
  },
];

export const MOCK_DS_EDGES: ConceptEdge[] = [
  { prereq_id: "prog_basics", concept_id: "loops_iteration" },
  { prereq_id: "prog_basics", concept_id: "recursion" },
  { prereq_id: "prog_basics", concept_id: "arrays_indexing" },
  { prereq_id: "prog_basics", concept_id: "strings" },
  { prereq_id: "loops_iteration", concept_id: "complexity_basics" },
  { prereq_id: "loops_iteration", concept_id: "linear_search" },
  { prereq_id: "arrays_indexing", concept_id: "linear_search" },
  { prereq_id: "arrays_indexing", concept_id: "linked_lists" },
  { prereq_id: "arrays_indexing", concept_id: "sorting_basics" },
  { prereq_id: "arrays_indexing", concept_id: "stacks_queues" },
  { prereq_id: "arrays_indexing", concept_id: "hashing" },
  { prereq_id: "arrays_indexing", concept_id: "heaps_priority_queues" },
  { prereq_id: "arrays_indexing", concept_id: "graphs_representations" },
  { prereq_id: "strings", concept_id: "tries" },
  { prereq_id: "recursion", concept_id: "sorting_advanced" },
  { prereq_id: "recursion", concept_id: "trees_binary" },
  { prereq_id: "recursion", concept_id: "graph_traversals_bfs_dfs" },
  { prereq_id: "complexity_basics", concept_id: "binary_search" },
  { prereq_id: "complexity_basics", concept_id: "sorting_basics" },
  { prereq_id: "complexity_basics", concept_id: "hashing" },
  { prereq_id: "complexity_basics", concept_id: "sorting_advanced" },
  { prereq_id: "linear_search", concept_id: "binary_search" },
  { prereq_id: "linked_lists", concept_id: "stacks_queues" },
  { prereq_id: "linked_lists", concept_id: "trees_binary" },
  { prereq_id: "linked_lists", concept_id: "graphs_representations" },
  { prereq_id: "binary_search", concept_id: "bst" },
  { prereq_id: "sorting_basics", concept_id: "sorting_advanced" },
  { prereq_id: "stacks_queues", concept_id: "graph_traversals_bfs_dfs" },
  { prereq_id: "hashing", concept_id: "graphs_representations" },
  { prereq_id: "trees_binary", concept_id: "bst" },
  { prereq_id: "trees_binary", concept_id: "heaps_priority_queues" },
  { prereq_id: "trees_binary", concept_id: "tries" },
  { prereq_id: "bst", concept_id: "avl_balanced_trees" },
  { prereq_id: "graphs_representations", concept_id: "graph_traversals_bfs_dfs" },
];

export const MOCK_QUICK_CONCEPT_IDS: readonly string[] = [
  "prog_basics",
  "loops_iteration",
  "recursion",
  "arrays_indexing",
  "complexity_basics",
  "linked_lists",
  "binary_search",
  "stacks_queues",
  "hashing",
  "trees_binary",
  "heaps_priority_queues",
  "graph_traversals_bfs_dfs",
];

export const MOCK_QUESTION_BANK: MockQuestionEntry[] = [
  {
    question: {
      id: "prog_basics_01",
      concept_id: "prog_basics",
      difficulty: "easy",
      format: "trace_output",
      prompt: "What does this C++17 program print?",
      code_snippet: `#include <iostream>
void bump(int* p) {
    *p += 3;
}
int main() {
    int x = 4;
    bump(&x);
    std::cout << x << "\\n";
    return 0;
}`,
      code_language: "cpp17",
      co_ids: ["CO1"],
      tags: ["pointers", "functions"],
    },
    expectedAnswer: "7",
    solutionExplanation:
      "Passing &x lets bump dereference p and increment x in place from 4 to 7.",
  },
  {
    question: {
      id: "loops_iteration_01",
      concept_id: "loops_iteration",
      difficulty: "easy",
      format: "trace_output",
      prompt: "What is the printed sum?",
      code_snippet: `#include <stdio.h>
int main(void) {
    int sum = 0;
    for (int i = 1; i <= 4; i++) {
        sum += i;
    }
    printf("%d\\n", sum);
    return 0;
}`,
      code_language: "c11",
      co_ids: ["CO1"],
      tags: ["for-loop"],
    },
    expectedAnswer: "10",
    solutionExplanation: "The loop adds 1 + 2 + 3 + 4 = 10.",
  },
  {
    question: {
      id: "recursion_01",
      concept_id: "recursion",
      difficulty: "easy",
      format: "trace_output",
      prompt: "What value does f(4) print?",
      code_snippet: `#include <iostream>
int f(int n) {
    if (n <= 1) return 1;
    return n + f(n - 2);
}
int main() {
    std::cout << f(4) << "\\n";
    return 0;
}`,
      code_language: "cpp17",
      co_ids: ["CO1", "CO2"],
      tags: ["base-case", "tracing"],
    },
    expectedAnswer: "7",
    solutionExplanation: "f(4) returns 4 + f(2) = 4 + (2 + f(0)) = 4 + 2 + 1 = 7.",
  },
  {
    question: {
      id: "arrays_indexing_01",
      concept_id: "arrays_indexing",
      difficulty: "easy",
      format: "mcq",
      prompt:
        "Given `int arr[5] = {10, 20, 30, 40, 50};`, what is the value of `*(arr + 3)`?",
      options: [
        { id: "a", text: "20" },
        { id: "b", text: "30" },
        { id: "c", text: "40" },
        { id: "d", text: "50" },
      ],
      co_ids: ["CO1", "CO2"],
      tags: ["pointer-arithmetic"],
    },
    correctOptionId: "c",
    solutionExplanation: "*(arr + 3) equals arr[3], which is the fourth element (40).",
  },
  {
    question: {
      id: "strings_01",
      concept_id: "strings",
      difficulty: "easy",
      format: "fill_blank",
      prompt:
        "How many bytes are allocated for `char word[] = \"DSA\";` in C11 (including the null terminator)?",
      co_ids: ["CO2"],
      tags: ["c-strings"],
    },
    acceptedAnswers: ["4"],
    solutionExplanation: "\"DSA\" holds 'D', 'S', 'A', and '\\0', totaling 4 bytes.",
  },
  {
    question: {
      id: "complexity_basics_01",
      concept_id: "complexity_basics",
      difficulty: "easy",
      format: "complexity",
      prompt: "What is the tight worst-case time complexity of halving `n` on every iteration?",
      code_snippet: `int steps = 0;
for (int i = n; i > 1; i /= 2) {
    steps++;
}`,
      code_language: "cpp17",
      options: [
        { id: "a", text: "O(1)" },
        { id: "b", text: "O(log n)" },
        { id: "c", text: "O(n)" },
        { id: "d", text: "O(n log n)" },
      ],
      co_ids: ["CO1"],
      tags: ["logarithmic"],
    },
    correctOptionId: "b",
    solutionExplanation: "Dividing i by 2 each step executes floor(log2 n) iterations, so O(log n).",
  },
  {
    question: {
      id: "linear_search_01",
      concept_id: "linear_search",
      difficulty: "easy",
      format: "complexity",
      prompt: "What is the worst-case time complexity of linear search in an unsorted array of size n?",
      options: [
        { id: "a", text: "O(1)" },
        { id: "b", text: "O(log n)" },
        { id: "c", text: "O(n)" },
        { id: "d", text: "O(n^2)" },
      ],
      co_ids: ["CO2"],
      tags: ["search"],
    },
    correctOptionId: "c",
    solutionExplanation: "When the key is absent or at the last index, all n elements are inspected.",
  },
  {
    question: {
      id: "linked_lists_01",
      concept_id: "linked_lists",
      difficulty: "medium",
      format: "mcq",
      prompt:
        "To insert `node` right after `prev` in a singly linked list without losing the tail, which order is safe?",
      options: [
        { id: "a", text: "prev->next = node; node->next = prev->next;" },
        { id: "b", text: "node->next = prev->next; prev->next = node;" },
        { id: "c", text: "prev = node; node->next = nullptr;" },
        { id: "d", text: "node->next = prev; prev->next = nullptr;" },
      ],
      co_ids: ["CO2", "CO3"],
      tags: ["singly-linked-list"],
    },
    correctOptionId: "b",
    solutionExplanation:
      "Save prev->next inside node->next first; otherwise overwriting prev->next loses the remaining chain.",
  },
  {
    question: {
      id: "binary_search_01",
      concept_id: "binary_search",
      difficulty: "medium",
      format: "mcq",
      prompt: "Why is `mid = low + (high - low) / 2` preferred over `(low + high) / 2` in C++?",
      options: [
        { id: "a", text: "It reduces time complexity from O(log n) to O(1)." },
        { id: "b", text: "It prevents signed integer overflow when low + high exceeds INT_MAX." },
        { id: "c", text: "It works on unsorted arrays." },
        { id: "d", text: "It guarantees finding the first duplicate." },
      ],
      co_ids: ["CO2"],
      tags: ["overflow-safety"],
    },
    correctOptionId: "b",
    solutionExplanation: "Subtracting low from high keeps intermediate values within index bounds.",
  },
  {
    question: {
      id: "sorting_basics_01",
      concept_id: "sorting_basics",
      difficulty: "easy",
      format: "mcq",
      prompt: "Which basic sorting algorithm runs in O(n) time when the input array is already sorted?",
      options: [
        { id: "a", text: "Selection sort" },
        { id: "b", text: "Insertion sort" },
        { id: "c", text: "Standard non-adaptive bubble sort without early exit" },
        { id: "d", text: "None of them" },
      ],
      co_ids: ["CO3"],
      tags: ["adaptive-sort"],
    },
    correctOptionId: "b",
    solutionExplanation:
      "Insertion sort performs only one comparison per element and zero shifts on sorted data.",
  },
  {
    question: {
      id: "stacks_queues_01",
      concept_id: "stacks_queues",
      difficulty: "easy",
      format: "fill_blank",
      prompt:
        "In a circular queue backed by an array of capacity 6 with `rear = 5`, what index does `(rear + 1) % 6` produce on enqueue?",
      co_ids: ["CO3"],
      tags: ["circular-queue"],
    },
    acceptedAnswers: ["0"],
    solutionExplanation: "(5 + 1) % 6 wraps around to index 0.",
  },
  {
    question: {
      id: "hashing_01",
      concept_id: "hashing",
      difficulty: "medium",
      format: "mcq",
      prompt: "Which collision resolution strategy stores colliding keys in a linked bucket at each slot?",
      options: [
        { id: "a", text: "Linear probing" },
        { id: "b", text: "Double hashing" },
        { id: "c", text: "Separate chaining" },
        { id: "d", text: "Quadratic probing" },
      ],
      co_ids: ["CO4"],
      tags: ["collisions"],
    },
    correctOptionId: "c",
    solutionExplanation: "Separate chaining keeps a bucket list per table index.",
  },
  {
    question: {
      id: "sorting_advanced_01",
      concept_id: "sorting_advanced",
      difficulty: "medium",
      format: "complexity",
      prompt: "What is the worst-case time complexity of Merge Sort on an array of size n?",
      options: [
        { id: "a", text: "O(n)" },
        { id: "b", text: "O(n log n)" },
        { id: "c", text: "O(n^2)" },
        { id: "d", text: "O(log n)" },
      ],
      co_ids: ["CO3"],
      tags: ["merge-sort"],
    },
    correctOptionId: "b",
    solutionExplanation:
      "Merge Sort always splits into two halves and merges in linear time per level across O(log n) levels.",
  },
  {
    question: {
      id: "trees_binary_01",
      concept_id: "trees_binary",
      difficulty: "medium",
      format: "mcq",
      prompt: "In which traversal is a node processed strictly after both its left and right subtrees?",
      options: [
        { id: "a", text: "Preorder" },
        { id: "b", text: "Inorder" },
        { id: "c", text: "Postorder" },
        { id: "d", text: "Level-order" },
      ],
      co_ids: ["CO4"],
      tags: ["traversals"],
    },
    correctOptionId: "c",
    solutionExplanation: "Postorder visits Left, then Right, then Root.",
  },
  {
    question: {
      id: "bst_01",
      concept_id: "bst",
      difficulty: "medium",
      format: "mcq",
      prompt: "Which traversal of a valid Binary Search Tree yields keys in ascending sorted order?",
      options: [
        { id: "a", text: "Preorder" },
        { id: "b", text: "Inorder" },
        { id: "c", text: "Postorder" },
        { id: "d", text: "Reverse preorder" },
      ],
      co_ids: ["CO4", "CO5"],
      tags: ["bst-invariant"],
    },
    correctOptionId: "b",
    solutionExplanation: "Inorder visits smaller left keys, the node, and larger right keys.",
  },
  {
    question: {
      id: "heaps_priority_queues_01",
      concept_id: "heaps_priority_queues",
      difficulty: "medium",
      format: "fill_blank",
      prompt:
        "In a 0-indexed binary heap stored in an array, what is the index of the left child of node at index 3?",
      co_ids: ["CO5"],
      tags: ["heap-indexing"],
    },
    acceptedAnswers: ["7"],
    solutionExplanation: "Left child index is 2 * i + 1 = 2 * 3 + 1 = 7.",
  },
  {
    question: {
      id: "tries_01",
      concept_id: "tries",
      difficulty: "medium",
      format: "complexity",
      prompt: "What is the time complexity to search for a word of length L in a Trie storing W words?",
      options: [
        { id: "a", text: "O(W)" },
        { id: "b", text: "O(L)" },
        { id: "c", text: "O(W log L)" },
        { id: "d", text: "O(1)" },
      ],
      co_ids: ["CO5"],
      tags: ["prefix-search"],
    },
    correctOptionId: "b",
    solutionExplanation: "Lookup follows at most one edge per character of the query string of length L.",
  },
  {
    question: {
      id: "graphs_representations_01",
      concept_id: "graphs_representations",
      difficulty: "medium",
      format: "complexity",
      prompt: "How much memory does an adjacency list require for a graph with V vertices and E edges?",
      options: [
        { id: "a", text: "O(V^2)" },
        { id: "b", text: "O(V + E)" },
        { id: "c", text: "O(E^2)" },
        { id: "d", text: "O(V log E)" },
      ],
      co_ids: ["CO6"],
      tags: ["space-complexity"],
    },
    correctOptionId: "b",
    solutionExplanation: "It stores V vertex list headers plus O(E) neighbor entries.",
  },
  {
    question: {
      id: "avl_balanced_trees_01",
      concept_id: "avl_balanced_trees",
      difficulty: "hard",
      format: "mcq",
      prompt:
        "Inserting into the right subtree of a node's left child causes a Left-Right (LR) imbalance. Which rotation sequence restores AVL balance?",
      options: [
        { id: "a", text: "Single right rotation at the root" },
        { id: "b", text: "Left rotation on the left child, then right rotation on the node" },
        { id: "c", text: "Right rotation on the left child, then left rotation on the node" },
        { id: "d", text: "Single left rotation at the root" },
      ],
      co_ids: ["CO5"],
      tags: ["rotations"],
    },
    correctOptionId: "b",
    solutionExplanation:
      "LR imbalance first rotates the left child left to convert to LL, then rotates the unbalanced node right.",
  },
  {
    question: {
      id: "graph_traversals_bfs_dfs_01",
      concept_id: "graph_traversals_bfs_dfs",
      difficulty: "medium",
      format: "mcq",
      prompt: "Which data structure drives standard Breadth-First Search (BFS) level-order exploration?",
      options: [
        { id: "a", text: "Stack" },
        { id: "b", text: "FIFO Queue" },
        { id: "c", text: "Disjoint Set" },
        { id: "d", text: "Trie" },
      ],
      co_ids: ["CO6"],
      tags: ["bfs"],
    },
    correctOptionId: "b",
    solutionExplanation: "A FIFO queue visits vertices in non-decreasing edge distance from the source.",
  },
];

export const MOCK_PRACTICE_EXTRAS: MockQuestionEntry[] = [
  {
    question: {
      id: "prog_basics_02",
      concept_id: "prog_basics",
      difficulty: "medium",
      format: "mcq",
      prompt: "What happens if a C++ function returns a pointer to a local stack variable?",
      options: [
        { id: "a", text: "It produces a dangling pointer because the stack frame ends on return." },
        { id: "b", text: "The compiler automatically moves it to the heap." },
        { id: "c", text: "The variable stays valid until program exit." },
        { id: "d", text: "It converts the pointer to a reference." },
      ],
      co_ids: ["CO1"],
      tags: ["stack-lifetime"],
    },
    correctOptionId: "a",
    solutionExplanation:
      "Local variables have automatic storage duration and become invalid once the function returns.",
  },
  {
    question: {
      id: "arrays_indexing_02",
      concept_id: "arrays_indexing",
      difficulty: "medium",
      format: "trace_output",
      prompt: "What does this C++17 snippet print?",
      code_snippet: `#include <iostream>
int main() {
    int a[4] = {2, 5, 8, 11};
    int* p = a + 1;
    std::cout << p[2] << "\\n";
    return 0;
}`,
      code_language: "cpp17",
      co_ids: ["CO1", "CO2"],
      tags: ["pointer-offset"],
    },
    expectedAnswer: "11",
    solutionExplanation: "p points to a[1], so p[2] accesses a[1 + 2] = a[3] = 11.",
  },
];

