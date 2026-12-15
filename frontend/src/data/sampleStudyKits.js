/**
 * Curated 1-click Sample Study Kits matching the full Pagiverse study data shape
 * (summary, key_points, timeline_dates, historians_quotes, cheat_sheet,
 *  flashcards, practice_questions, mind_map, glossary).
 */
export const SAMPLE_STUDY_KITS = [
  {
    id: 'sample-algorithms',
    shortLabel: 'Algorithms',
    domainTag: 'Computer Science',
    title: 'Algorithms & Complexity Analysis',
    filename: 'Sample_Algorithms_Complexity_Ch3.pdf',
    subtitle: 'Divide & conquer, asymptotic bounds, sorting stability, and Master Theorem.',
    accent: 'emerald',
    pageCount: 4,
    analytics: {
      summary: `### Page 1 Summary
- Asymptotic notation (Big-O, Big-Omega, Big-Theta) characterizes how runtime scales with input size n while ignoring hardware constants.
- Worst-case guarantees matter most in latency-sensitive systems, whereas amortized analysis captures occasional expensive operations such as dynamic array resizing.
- Recurrence relations express the running time of recursive algorithms in terms of smaller subproblems.

### Page 2 Summary
- Merge Sort recursively splits an array in half, sorts both halves, and performs an O(n) linear merge to guarantee O(n log n) time in every case.
- Because the merge step takes from the left subarray on ties, Merge Sort is inherently stable but requires O(n) auxiliary space.
- Comparison-based sorting algorithms have a provable lower bound of Omega(n log n) comparisons using decision-tree height.

### Page 3 Summary
- Quicksort partitions elements in-place around a pivot so smaller values move left and larger values move right.
- Randomized or median-of-three pivot selection yields O(n log n) expected runtime and prevents adversarial O(n^2) degradation on already-sorted inputs.
- Cache locality makes tuned Quicksort faster in practice than Merge Sort despite having a worse theoretical worst case.

### Page 4 Summary
- The Master Theorem solves divide-and-conquer recurrences of the form T(n) = aT(n/b) + f(n) by comparing f(n) against the watershed function n^(log_b a).
- Case 1 (leaf-heavy) yields Theta(n^(log_b a)), Case 2 (balanced levels) yields Theta(n^(log_b a) log n), and Case 3 (root-heavy) yields Theta(f(n)).
- Recurrences with unequal splits like T(n) = T(n/3) + T(2n/3) + n require recursion trees or the Akra-Bazzi method.`,
      key_points: [
        'Any comparison sort must distinguish among n! possible permutations, forcing a binary decision tree of height at least log2(n!) = Omega(n log n).',
        'Merge Sort spends O(n) work at each of its log2(n) recursion levels, matching Master Theorem Case 2 (a=2, b=2, f(n)=Theta(n)).',
        'Quicksort requires O(log n) auxiliary stack space on average when recursing on the smaller partition first, avoiding stack overflow.',
        'Non-comparison sorts such as Counting Sort and Radix Sort bypass the Omega(n log n) barrier by exploiting bounded integer keys.',
        'Tight Big-Theta bounds require proving both an asymptotic upper bound (Big-O) and a matching lower bound (Big-Omega).',
      ],
      timeline_dates: [
        '1945 - John von Neumann designed Merge Sort for the EDVAC stored-program computer.',
        '1959 - Tony Hoare invented Quicksort while working on machine translation in Moscow.',
        '1964 - J. W. J. Williams introduced Heap Sort and the binary heap data structure.',
        '1980 - Bentley, Haken, and Saxe formalized the Master Theorem for divide-and-conquer recurrences.',
        '2002 - Tim Peters created Timsort, blending Merge Sort and Insertion Sort for real-world data.',
      ],
      historians_quotes: [
        'Premature optimization is the root of all evil. — Donald Knuth, The Art of Computer Programming',
        'Master Theorem: For T(n) = aT(n/b) + f(n) with a >= 1 and b > 1, compare f(n) polynomially with n^(log_b a).',
        'Decision-Tree Lower Bound Theorem: Every deterministic comparison sort performs Omega(n log n) comparisons in the worst case.',
      ],
      cheat_sheet: [
        'Merge Sort: O(n log n) best/avg/worst | O(n) auxiliary space | Stable',
        'Quicksort: O(n log n) avg | O(n^2) worst | O(log n) stack space | Unstable, in-place',
        'Heap Sort: O(n log n) worst | O(1) auxiliary space | Unstable, in-place',
        'Binary Search: T(n) = T(n/2) + O(1) -> Theta(log n) (Master Theorem Case 2)',
        'Stirling Approximation: log2(n!) = Theta(n log n)',
      ],
      flashcards: [
        {
          question: 'Why is Omega(n log n) a lower bound for all comparison-based sorting algorithms?',
          answer: 'A comparison sort must distinguish all n! input permutations; a binary decision tree with n! leaves has height at least log2(n!) = Omega(n log n).',
        },
        {
          question: 'What is the time and space complexity of standard Merge Sort?',
          answer: 'O(n log n) time in best, average, and worst cases, O(n) auxiliary space, and it preserves stability.',
        },
        {
          question: 'How does randomized pivot selection protect Quicksort from worst-case behavior?',
          answer: 'Picking a uniformly random pivot eliminates adversarial inputs (such as sorted arrays) and guarantees O(n log n) expected runtime regardless of input order.',
        },
        {
          question: 'When does Case 2 of the Master Theorem apply?',
          answer: 'When f(n) = Theta(n^(log_b a)), meaning every level of the recursion tree does roughly equal work, giving T(n) = Theta(n^(log_b a) log n).',
        },
        {
          question: 'Why does Quicksort often outperform Merge Sort in practice despite identical average complexity?',
          answer: 'Quicksort partitions arrays in-place with sequential memory access, giving superior CPU cache locality and avoiding repeated heap allocations.',
        },
      ],
      practice_questions: [
        {
          question: 'Which sorting algorithm guarantees O(n log n) worst-case runtime AND preserves the relative order of equal keys?',
          options: ['Quicksort', 'Merge Sort', 'Heap Sort', 'Selection Sort'],
          correct_index: 1,
          explanation: 'Merge Sort guarantees O(n log n) worst-case complexity through balanced halving and stays stable when ties pick from the left half first.',
          difficulty: 'easy',
        },
        {
          question: 'What causes deterministic Quicksort with a first-element pivot to degrade to O(n^2)?',
          options: [
            'High CPU cache miss rate on random arrays',
            'Input that is already sorted or reverse-sorted',
            'Using O(n) auxiliary merge buffers',
            'Having an even number of elements',
          ],
          correct_index: 1,
          explanation: 'On already-sorted input, the first element is the minimum, yielding unbalanced partitions of sizes 0 and n-1 at every step.',
          difficulty: 'easy',
        },
        {
          question: 'Using the Master Theorem, what is the tight asymptotic bound for T(n) = 2T(n/2) + O(n)?',
          options: ['Theta(n)', 'Theta(n log n)', 'Theta(n^2)', 'Theta(log n)'],
          correct_index: 1,
          explanation: 'With a=2 and b=2, n^(log_b a) = n^1 matches f(n) = Theta(n), which satisfies Case 2 and yields Theta(n log n).',
          difficulty: 'medium',
        },
        {
          question: 'Why can Radix Sort achieve O(d(n + k)) linear time without contradicting the Omega(n log n) sorting lower bound?',
          options: [
            'It uses parallel threads on modern CPUs',
            'It avoids pairwise element comparisons by bucketing digits directly',
            'It sorts only prime numbers',
            'It uses randomized pivot partitioning',
          ],
          correct_index: 1,
          explanation: 'The Omega(n log n) lower bound applies strictly to comparison-based models; Radix Sort uses positional digit indexing instead.',
          difficulty: 'medium',
        },
        {
          question: 'For T(n) = 4T(n/2) + n, which Master Theorem case applies and what is T(n)?',
          options: [
            'Case 1 — Theta(n^2) because recursion leaves dominate',
            'Case 2 — Theta(n log n) because work is balanced',
            'Case 3 — Theta(n) because the root dominates',
            'Master Theorem does not apply because a > b',
          ],
          correct_index: 0,
          explanation: 'Here n^(log_2 4) = n^2 grows polynomially faster than f(n) = n, so Case 1 applies and T(n) = Theta(n^2).',
          difficulty: 'hard',
        },
      ],
      mind_map: {
        id: 'root',
        label: 'Algorithms & Complexity',
        summary: 'Core analytical tools for measuring scalability, solving divide-and-conquer recurrences, and choosing optimal sorting strategies.',
        branches: [
          {
            id: 'b-0',
            label: 'Asymptotic Bounds',
            summary: 'Mathematical notations that express runtime growth rates independent of hardware constants.',
            page_ref: 'Page 01',
            leaves: [
              { id: 'b-0-l-0', label: 'Big-O / Omega / Theta', summary: 'Upper, lower, and tight growth bounds as input size n approaches infinity.', page_ref: 'Page 01' },
              { id: 'b-0-l-1', label: 'Amortized Analysis', summary: 'Averages occasional expensive operations across a sequence of cheap ones.', page_ref: 'Page 01' },
            ],
          },
          {
            id: 'b-1',
            label: 'Merge Sort',
            summary: 'Stable divide-and-conquer sort guaranteeing O(n log n) worst-case runtime.',
            page_ref: 'Page 02',
            leaves: [
              { id: 'b-1-l-0', label: 'O(n) Linear Merge', summary: 'Combines two sorted halves while preserving equal-key ordering.', page_ref: 'Page 02' },
              { id: 'b-1-l-1', label: 'Decision-Tree Bound', summary: 'Proves Omega(n log n) minimum comparisons for all comparison sorts.', page_ref: 'Page 02' },
            ],
          },
          {
            id: 'b-2',
            label: 'Quicksort',
            summary: 'Cache-friendly in-place partitioning algorithm with O(n log n) expected time.',
            page_ref: 'Page 03',
            leaves: [
              { id: 'b-2-l-0', label: 'Randomized Pivot', summary: 'Neutralizes adversarial sorted inputs and prevents O(n^2) chains.', page_ref: 'Page 03' },
              { id: 'b-2-l-1', label: 'Cache Locality', summary: 'Sequential in-place swaps make Quicksort fast on real hardware.', page_ref: 'Page 03' },
            ],
          },
          {
            id: 'b-3',
            label: 'Master Theorem',
            summary: 'Three-case formula solving T(n) = aT(n/b) + f(n) via n^(log_b a).',
            page_ref: 'Page 04',
            leaves: [
              { id: 'b-3-l-0', label: 'Case 1: Leaf-Heavy', summary: 'When f(n) is polynomially smaller than n^(log_b a), leaves dominate.', page_ref: 'Page 04' },
              { id: 'b-3-l-1', label: 'Case 2: Balanced', summary: 'Equal work per level multiplies watershed term by log n.', page_ref: 'Page 04' },
            ],
          },
        ],
      },
      glossary: [
        { term: 'Big-Theta (Θ)', definition: 'Tight asymptotic bound showing f(n) grows at the exact same order as g(n) up to constant factors.', category: 'formula', page_ref: 'Page 01' },
        { term: 'Sorting Stability', definition: 'Property where elements with equal keys maintain their original relative input order after sorting.', category: 'concept', page_ref: 'Page 02' },
        { term: 'Master Theorem', definition: 'Closed-form method to bound recurrences T(n) = aT(n/b) + f(n) by comparing f(n) to n^(log_b a).', category: 'law', page_ref: 'Page 04' },
        { term: 'Pivot Partitioning', definition: 'In-place rearrangement placing elements <= pivot on the left and > pivot on the right in O(n) time.', category: 'concept', page_ref: 'Page 03' },
        { term: 'Decision-Tree Lower Bound', definition: 'Information-theoretic proof that comparison sorts require at least log2(n!) = Omega(n log n) comparisons.', category: 'law', page_ref: 'Page 02' },
        { term: 'Tony Hoare', definition: 'Computer scientist who invented Quicksort in 1959 and formalized Hoare logic for program verification.', category: 'person', page_ref: 'Page 03' },
      ],
    },
  },
  {
    id: 'sample-history',
    shortLabel: 'History',
    domainTag: 'Modern History',
    title: 'Modern Indian History: 1857–1947',
    filename: 'Sample_Modern_Indian_History.pdf',
    subtitle: 'Constitutional milestones, mass movements, key acts, and landmark timelines.',
    accent: 'amber',
    pageCount: 4,
    analytics: {
      summary: `### Page 1 Summary
- The Revolt of 1857 began at Meerut on 10 May 1857 and ended East India Company rule through the Government of India Act 1858.
- Crown administration replaced the Governor-General with a Viceroy and established the Secretary of State for India in London.
- The Indian National Congress was founded in December 1885 in Bombay to provide an all-India political platform.

### Page 2 Summary
- Lord Curzon's Partition of Bengal (1905) catalyzed the Swadeshi and Boycott movements, expanding nationalist mobilization beyond petitions.
- The Indian Councils Act 1909 (Morley-Minto Reforms) introduced separate electorates, deepening institutional divisions.
- The Lucknow Pact (1916) temporarily united Congress and the Muslim League around joint constitutional demands.

### Page 3 Summary
- Following the Rowlatt Act and the Jallianwala Bagh massacre (1919), Mahatma Gandhi launched the Non-Cooperation Movement (1920) anchored in Satyagraha.
- The Lahore Session of Congress (1929) declared Purna Swaraj (Complete Independence) as the national goal.
- The Dandi Salt March (1930) launched Civil Disobedience by challenging the colonial salt monopoly across coastal and inland provinces.

### Page 4 Summary
- The Government of India Act 1935 introduced provincial autonomy and laid the structural blueprint for an All-India Federation.
- In August 1942, the Quit India Movement called for an immediate British withdrawal under the slogan "Do or Die".
- The Mountbatten Plan and Indian Independence Act 1947 culminated in sovereignty on 15 August 1947.`,
      key_points: [
        'Queen Victoria’s Proclamation of 1858 ended the Doctrine of Lapse and promised non-interference in religious customs.',
        'The Swadeshi movement pioneered indigenous enterprise, national schools, and constructive boycott tactics later scaled in 1920 and 1930.',
        'Gandhi withdrew Non-Cooperation in February 1922 after the Chauri Chaura incident to uphold strict non-violence.',
        'The Poona Pact (1932) between Gandhi and Dr. B. R. Ambedkar replaced separate electorates for depressed classes with reserved seats in joint electorates.',
        'Over half of the administrative framework in the 1950 Constitution of India drew directly from the Government of India Act 1935.',
      ],
      timeline_dates: [
        '1857 - Uprising begins at Meerut on 10 May, spreading across Delhi, Kanpur, Lucknow, and Jhansi.',
        '1858 - Government of India Act transfers governance from the East India Company to the British Crown.',
        '1885 - First session of the Indian National Congress held in Bombay under W. C. Bonnerjee.',
        '1905 - Partition of Bengal sparks the Swadeshi and Boycott movement.',
        '1919 - Rowlatt Act enacted and Jallianwala Bagh massacre occurs in Amritsar.',
        '1920 - Non-Cooperation Movement launched nationwide under Mahatma Gandhi.',
        '1930 - Dandi Salt March initiates the Civil Disobedience Movement.',
        '1935 - Government of India Act establishes provincial autonomy and federal court.',
        '1942 - Quit India Resolution passed at Gowalia Tank Maidan, Bombay.',
        '1947 - Indian Independence Act enacted; India attains independence on 15 August.',
      ],
      historians_quotes: [
        'Swaraj is my birthright and I shall have it. — Bal Gangadhar Tilak',
        'Government of India Act 1858 — Abolished the Board of Control and Court of Directors, transferring power to the British Crown.',
        'We shall either free India or die in the attempt. — Mahatma Gandhi, Quit India Speech (8 August 1942)',
        'Government of India Act 1935 — Introduced bicameral legislatures in six provinces and ended dyarchy at the provincial level.',
      ],
      cheat_sheet: [
        '1858 Act: Crown rule begins; Lord Canning becomes first Viceroy',
        '1909 Morley-Minto Reforms: Introduced separate electorates',
        '1919 Montagu-Chelmsford Reforms: Introduced dyarchy in provinces',
        '1929 Lahore Session (Jawaharlal Nehru): Purna Swaraj resolution',
        '1932 Poona Pact: Joint electorates with reserved seats (Gandhi & Ambedkar)',
        '1935 Act: Provincial autonomy + Federal Court + Reserve Bank blueprint',
      ],
      flashcards: [
        {
          question: 'What major constitutional change followed the Revolt of 1857?',
          answer: 'The Government of India Act 1858 transferred administration from the East India Company directly to the British Crown, making Lord Canning the first Viceroy.',
        },
        {
          question: 'Why was the Partition of Bengal (1905) a turning point in the nationalist movement?',
          answer: 'It sparked the Swadeshi and Boycott movements, shifting Indian nationalism from elite constitutional petitions to mass economic and cultural mobilization.',
        },
        {
          question: 'What did the Poona Pact of 1932 establish?',
          answer: 'Signed between Mahatma Gandhi and Dr. B. R. Ambedkar, it replaced separate electorates for depressed classes with increased reserved seats within joint electorates.',
        },
        {
          question: 'Why did Mahatma Gandhi choose salt as the symbol of the 1930 Civil Disobedience Movement?',
          answer: 'Salt was an everyday necessity taxed under a state monopoly, making it a unifying grievance across every region, class, and community.',
        },
        {
          question: 'How did the Government of India Act 1935 reshape provincial governance?',
          answer: 'It abolished provincial dyarchy and granted provincial autonomy, allowing elected Indian ministries to take office after the 1937 elections.',
        },
      ],
      practice_questions: [
        {
          question: 'Which legislation ended East India Company rule and placed India directly under the British Crown?',
          options: [
            'Charter Act of 1833',
            'Government of India Act 1858',
            'Indian Councils Act 1909',
            'Government of India Act 1935',
          ],
          correct_index: 1,
          explanation: 'Passed in the wake of the 1857 revolt, the Government of India Act 1858 vested authority directly in the Crown via the Secretary of State and Viceroy.',
          difficulty: 'easy',
        },
        {
          question: 'Which event directly prompted Mahatma Gandhi to suspend the Non-Cooperation Movement in February 1922?',
          options: [
            'The Partition of Bengal',
            'The Chauri Chaura incident',
            'The Simon Commission arrival',
            'The Cripps Mission breakdown',
          ],
          correct_index: 1,
          explanation: 'After protesters set fire to a police station at Chauri Chaura, Gandhi suspended the movement to maintain strict non-violent discipline.',
          difficulty: 'easy',
        },
        {
          question: 'Which pair correctly matches a colonial constitutional act with its defining feature?',
          options: [
            '1909 Act — Provincial Autonomy',
            '1919 Act — Dyarchy in the Provinces',
            '1935 Act — Abolition of the Viceroy',
            '1858 Act — Separate Electorates',
          ],
          correct_index: 1,
          explanation: 'The Government of India Act 1919 (Montagu-Chelmsford Reforms) introduced provincial dyarchy by dividing subjects into Reserved and Transferred lists.',
          difficulty: 'medium',
        },
        {
          question: 'What was the historic declaration adopted at the 1929 Lahore Session of the Indian National Congress?',
          options: [
            'Dominion Status within the Empire',
            'Purna Swaraj (Complete Independence)',
            'The Lucknow Pact',
            'Acceptance of the Communal Award',
          ],
          correct_index: 1,
          explanation: 'Presided over by Jawaharlal Nehru, the Lahore Session declared Purna Swaraj and fixed 26 January 1930 as Independence Day.',
          difficulty: 'medium',
        },
        {
          question: 'How did the Poona Pact (1932) modify the British Communal Award?',
          options: [
            'It created a bicameral federal parliament immediately',
            'It replaced separate electorates for depressed classes with increased reserved seats in joint electorates',
            'It abolished all reserved seats across provincial assemblies',
            'It merged the Muslim League into the Indian National Congress',
          ],
          correct_index: 1,
          explanation: 'Gandhi and Ambedkar agreed to retain joint electorates while substantially increasing reserved representation for depressed classes.',
          difficulty: 'hard',
        },
      ],
      mind_map: {
        id: 'root',
        label: 'Modern Indian History',
        summary: 'Constitutional evolution and mass nationalist movements from the 1857 uprising to independence in 1947.',
        branches: [
          {
            id: 'b-0',
            label: 'Crown Rule & Early INC',
            summary: 'Transition from Company rule after 1857 and the rise of organized national politics.',
            page_ref: 'Page 01',
            leaves: [
              { id: 'b-0-l-0', label: '1858 Act & Viceroy', summary: 'Direct Crown control ended East India Company governance.', page_ref: 'Page 01' },
              { id: 'b-0-l-1', label: '1885 INC Foundation', summary: 'Created an all-India forum for constitutional reform.', page_ref: 'Page 01' },
            ],
          },
          {
            id: 'b-1',
            label: 'Swadeshi & Reforms',
            summary: 'Mass economic boycott after 1905 alongside early colonial council reforms.',
            page_ref: 'Page 02',
            leaves: [
              { id: 'b-1-l-0', label: '1905 Partition of Bengal', summary: 'Triggered Swadeshi enterprise and boycott of foreign goods.', page_ref: 'Page 02' },
              { id: 'b-1-l-1', label: '1909 & 1916 Shifts', summary: 'Morley-Minto separate electorates vs Lucknow Pact unity.', page_ref: 'Page 02' },
            ],
          },
          {
            id: 'b-2',
            label: 'Gandhian Mass Era',
            summary: 'Nationwide non-violent mobilization through Non-Cooperation and Civil Disobedience.',
            page_ref: 'Page 03',
            leaves: [
              { id: 'b-2-l-0', label: '1920 Non-Cooperation', summary: 'Boycott of titles, courts, and colleges suspended after Chauri Chaura.', page_ref: 'Page 03' },
              { id: 'b-2-l-1', label: '1930 Dandi March', summary: 'Challenged the colonial salt tax to launch Civil Disobedience.', page_ref: 'Page 03' },
            ],
          },
          {
            id: 'b-3',
            label: 'Road to 1947',
            summary: 'Constitutional framework of 1935, Quit India 1942, and independence.',
            page_ref: 'Page 04',
            leaves: [
              { id: 'b-3-l-0', label: '1935 Provincial Autonomy', summary: 'Ended provincial dyarchy and shaped the 1950 Constitution.', page_ref: 'Page 04' },
              { id: 'b-3-l-1', label: '1942 Quit India', summary: 'Final mass demand for immediate independence.', page_ref: 'Page 04' },
            ],
          },
        ],
      },
      glossary: [
        { term: 'Satyagraha', definition: 'Gandhian philosophy and method of resolute, non-violent civil resistance grounded in truth.', category: 'concept', page_ref: 'Page 03' },
        { term: 'Swadeshi', definition: 'Movement promoting domestically manufactured Indian goods and boycotting British imports.', category: 'concept', page_ref: 'Page 02' },
        { term: 'Dyarchy (1919 Act)', definition: 'Dual provincial governance splitting portfolios into Reserved (British) and Transferred (Indian ministers) subjects.', category: 'law', page_ref: 'Page 02' },
        { term: 'Purna Swaraj', definition: 'Complete independence from British rule declared at the 1929 Lahore Congress Session.', category: 'concept', page_ref: 'Page 03' },
        { term: 'Poona Pact (1932)', definition: 'Agreement replacing separate electorates for depressed classes with reserved seats in joint electorates.', category: 'law', page_ref: 'Page 03' },
        { term: 'Dr. B. R. Ambedkar', definition: 'Jurist, social reformer, and chief architect of the Constitution of India.', category: 'person', page_ref: 'Page 03' },
      ],
    },
  },
  {
    id: 'sample-biology',
    shortLabel: 'Cell Biology',
    domainTag: 'Life Sciences',
    title: 'Cell Cycle, Mitosis & Checkpoints',
    filename: 'Sample_Cell_Biology_Mitosis.pdf',
    subtitle: 'Interphase replication, PMAT mitotic phases, spindle checkpoints, and cytokinesis.',
    accent: 'sky',
    pageCount: 3,
    analytics: {
      summary: `### Page 1 Summary
- The eukaryotic cell cycle alternates between Interphase (G1, S, G2) and M phase (mitosis plus cytokinesis) to produce two genetically identical daughter cells.
- During S (Synthesis) phase, DNA polymerase replicates the entire genome so each chromosome consists of two identical sister chromatids joined at the centromere.
- Cyclin-dependent kinases (CDKs) paired with oscillating cyclin proteins act as the biochemical engine driving transitions between cycle phases.

### Page 2 Summary
- Mitosis proceeds through four ordered phases (PMAT): Prophase condenses chromatin and builds the mitotic spindle, while Metaphase aligns chromosomes along the equatorial plate.
- During Anaphase, separase cleaves cohesin rings so spindle microtubules pull sister chromatids to opposite cell poles.
- Telophase reassembles nuclear envelopes around each chromosome set and decondenses chromatin back into transcriptionally active form.

### Page 3 Summary
- Three primary checkpoints (G1 restriction, G2/M DNA-damage, and Metaphase spindle assembly) prevent mutated or misaligned genomes from dividing.
- The tumor suppressor p53 halts the cycle at G1 to enable DNA repair or triggers apoptosis if damage is irreparable.
- Cytokinesis divides the cytoplasm via an actin-myosin cleavage furrow in animal cells and a Golgi-derived cell plate in plant cells.`,
      key_points: [
        'Cells spend roughly 90% of their lifetime in Interphase growing organelles (G1), duplicating DNA (S), and synthesizing mitotic proteins (G2).',
        'Kinetochore microtubules attach to protein complexes at each centromere; proper bi-orientation creates tension required to silence the spindle checkpoint.',
        'Loss-of-function mutations in tumor suppressors like p53 or Rb remove braking mechanisms, enabling uncontrolled proliferation typical of oncogenesis.',
        'Unlike meiosis, mitosis preserves chromosome ploidy (2n -> 2n) without homologous recombination or crossing over.',
        'Quiescent cells such as mature neurons exit G1 into the non-dividing G0 state.',
      ],
      timeline_dates: [
        '1882 - Walther Flemming coined the term "mitosis" and detailed chromosome thread behavior.',
        '1953 - Alma Howard and Stephen Pelc defined the G1, S, G2, and M phases of the cell cycle.',
        '1979 - p53 protein discovered and later established as the "guardian of the genome".',
        '2001 - Leland Hartwell, Tim Hunt, and Paul Nurse awarded the Nobel Prize for discovering CDKs and cyclins.',
      ],
      historians_quotes: [
        'Omnis cellula e cellula (Every cell arises from a pre-existing cell). — Rudolf Virchow',
        'Spindle Assembly Checkpoint Rule: Anaphase cannot initiate until every kinetochore achieves bipolar spindle attachment.',
      ],
      cheat_sheet: [
        'Interphase order: G1 (growth) -> S (DNA replication) -> G2 (prep for mitosis)',
        'Mitosis mnemonic PMAT: Prophase -> Metaphase -> Anaphase -> Telophase',
        'Ploidy check: Mitosis keeps 2n -> 2n (diploid to diploid identical daughters)',
        'Key regulators: Cyclins + CDKs (accelerators) | p53 & Rb (checkpoint brakes)',
        'Cytokinesis contrast: Animal = Cleavage furrow (actin ring) | Plant = Cell plate (vesicles)',
      ],
      flashcards: [
        {
          question: 'During which sub-phase of Interphase is genomic DNA replicated?',
          answer: 'S (Synthesis) phase, producing identical sister chromatids held together by cohesin complexes at the centromere.',
        },
        {
          question: 'What molecular event triggers the transition from Metaphase to Anaphase?',
          answer: 'Activation of the enzyme separase cleaves cohesin rings holding sister chromatids together, allowing spindle fibers to pull them to opposite poles.',
        },
        {
          question: 'How does the p53 protein protect genome integrity at the G1 checkpoint?',
          answer: 'When DNA damage is detected, p53 activates p21 to inhibit CDK activity, pausing division for repair—or initiating apoptosis if damage is too severe.',
        },
        {
          question: 'How does cytokinesis differ between animal and plant cells?',
          answer: 'Animal cells pinch inward using a contractile actin-myosin cleavage furrow, whereas rigid plant cells build a new cell wall from the center outward via a cell plate.',
        },
        {
          question: 'What is verified at the Metaphase (Spindle Assembly) checkpoint?',
          answer: 'It ensures every chromosome’s kinetochores are properly attached to spindle microtubules from opposite poles before sister chromatids separate.',
        },
      ],
      practice_questions: [
        {
          question: 'In which phase of the cell cycle do chromosomes duplicate to form sister chromatids?',
          options: ['G1 phase', 'S phase', 'Metaphase', 'Cytokinesis'],
          correct_index: 1,
          explanation: 'DNA synthesis occurs exclusively during the S (Synthesis) phase of Interphase prior to entering G2 and mitosis.',
          difficulty: 'easy',
        },
        {
          question: 'Which mitotic stage is characterized by sister chromatids separating and moving toward opposite poles?',
          options: ['Prophase', 'Metaphase', 'Anaphase', 'Telophase'],
          correct_index: 2,
          explanation: 'In Anaphase, cohesin cleavage frees sister chromatids to migrate poleward along shortening kinetochore microtubules.',
          difficulty: 'easy',
        },
        {
          question: 'Why must the Spindle Assembly Checkpoint block Anaphase if a single chromosome lacks bipolar attachment?',
          options: [
            'To prevent DNA polymerase from re-replicating S phase',
            'To avoid aneuploidy (unequal chromosome distribution in daughter cells)',
            'To delay formation of the plant cell plate during G1',
            'To increase cyclin degradation before Prophase',
          ],
          correct_index: 1,
          explanation: 'Premature separation without bipolar attachment leaves one daughter cell with an extra chromosome and the other missing one (aneuploidy).',
          difficulty: 'medium',
        },
        {
          question: 'What distinguishes plant cell cytokinesis from animal cell cytokinesis?',
          options: [
            'Plant cells skip Telophase entirely',
            'Plant cells form a central cell plate from Golgi vesicles instead of a cleavage furrow',
            'Animal cells use cellulose fibers to split the nucleus',
            'Plant cells divide into four haploid cells during mitosis',
          ],
          correct_index: 1,
          explanation: 'Because plant cells have rigid cell walls, Golgi-derived vesicles fuse along the equator to form a cell plate that matures into a new wall.',
          difficulty: 'medium',
        },
        {
          question: 'A cell line carries a biallelic loss-of-function mutation in TP53 (encoding p53). What is the most direct cellular consequence after UV-induced DNA breaks?',
          options: [
            'Permanent arrest in G0 phase',
            'Failure to halt at G1/S, permitting damaged DNA to enter replication',
            'Immediate cleavage of cohesin rings during Interphase',
            'Duplication of the nuclear envelope during Metaphase',
          ],
          correct_index: 1,
          explanation: 'Without functional p53 to induce CDK inhibitor p21, damaged cells bypass the G1 checkpoint and propagate mutations into S phase.',
          difficulty: 'hard',
        },
      ],
      mind_map: {
        id: 'root',
        label: 'Cell Cycle & Mitosis',
        summary: 'Regulated sequence of genome replication, mitotic chromosome segregation, checkpoint surveillance, and cytoplasmic division.',
        branches: [
          {
            id: 'b-0',
            label: 'Interphase (G1 · S · G2)',
            summary: 'Preparation stage occupying ~90% of the cell cycle, culminating in duplicated sister chromatids.',
            page_ref: 'Page 01',
            leaves: [
              { id: 'b-0-l-0', label: 'S Phase Replication', summary: 'Duplicates the genome so each chromosome has two sister chromatids.', page_ref: 'Page 01' },
              { id: 'b-0-l-1', label: 'Cyclin-CDK Engine', summary: 'Oscillating cyclins activate CDKs to drive phase transitions.', page_ref: 'Page 01' },
            ],
          },
          {
            id: 'b-1',
            label: 'Mitosis (PMAT)',
            summary: 'Four ordered nuclear division stages ensuring faithful 2n -> 2n chromosome inheritance.',
            page_ref: 'Page 02',
            leaves: [
              { id: 'b-1-l-0', label: 'Prophase & Metaphase', summary: 'Condenses chromosomes and aligns kinetochores on the metaphase plate.', page_ref: 'Page 02' },
              { id: 'b-1-l-1', label: 'Anaphase & Telophase', summary: 'Separase cleaves cohesin; chromatids separate and nuclei reform.', page_ref: 'Page 02' },
            ],
          },
          {
            id: 'b-2',
            label: 'Checkpoints & Cytokinesis',
            summary: 'Quality-control gates preventing mutations and physical division into two daughter cells.',
            page_ref: 'Page 03',
            leaves: [
              { id: 'b-2-l-0', label: 'p53 & Spindle Gate', summary: 'Halts division on DNA damage or unattached kinetochores.', page_ref: 'Page 03' },
              { id: 'b-2-l-1', label: 'Furrow vs Cell Plate', summary: 'Actin ring in animal cells; Golgi vesicle plate in plant cells.', page_ref: 'Page 03' },
            ],
          },
        ],
      },
      glossary: [
        { term: 'Sister Chromatids', definition: 'Identical copies of a replicated chromosome joined at the centromere by cohesin rings.', category: 'concept', page_ref: 'Page 01' },
        { term: 'Cyclin-Dependent Kinase (CDK)', definition: 'Regulatory enzyme family that phosphorylates target proteins to advance cell cycle phases when bound to cyclins.', category: 'concept', page_ref: 'Page 01' },
        { term: 'Kinetochore', definition: 'Protein assembly on the centromere where spindle microtubules attach to move chromosomes.', category: 'concept', page_ref: 'Page 02' },
        { term: 'p53 Tumor Suppressor', definition: 'Transcription factor that pauses the G1 checkpoint for DNA repair or induces apoptosis.', category: 'law', page_ref: 'Page 03' },
        { term: 'Cytokinesis', definition: 'Physical division of cytoplasm following mitosis to yield two distinct daughter cells.', category: 'concept', page_ref: 'Page 03' },
        { term: 'Walther Flemming', definition: 'Biologist who first observed and named mitosis in 1882.', category: 'person', page_ref: 'Page 02' },
      ],
    },
  },
];
