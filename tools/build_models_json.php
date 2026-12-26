<?php
/**
 * Builds AnatomeX models.json cleanly for all 15 3D exhibits (7 Human Anatomy + 6 Cells & Organelles + 2 DNA & Viruses)
 * wiring exact Z-Anatomy meshGroups from tools/organs_manifest.json.
 */

$root = 'C:/xampp/htdocs/anatomex';
$existing = json_decode(file_get_contents("$root/models.json"), true);
$manifestPath = "$root/tools/organs_manifest.json";
$manifest = file_exists($manifestPath) ? json_decode(file_get_contents($manifestPath), true) : [];

$existingById = [];
foreach (($existing['models'] ?? []) as $m) {
    $existingById[$m['id']] = $m;
}

function groupMeshes(array $manifest, string $slug): array {
    $groups = [];
    foreach (($manifest[$slug] ?? []) as $item) {
        $ls = $item['layer_slug'];
        if (!isset($groups[$ls])) $groups[$ls] = [];
        $groups[$ls][] = $item['mesh_key'];
    }
    return $groups;
}

function p(string $name, string $sys, string $loc, string $fn, string $rel, string $src): array {
    return [
        'display_name' => $name,
        'system_name' => $sys,
        'location_text' => $loc,
        'function_text' => $fn,
        'related_parts' => $rel,
        'source_name' => $src,
        'review_status' => 'needs_review',
    ];
}

// 1. Human Body (preserve existing + tag category)
$humanBody = $existingById['human_body'];
$humanBody['category'] = 'anatomy';
$humanBody['unitLabel'] = 'body systems';

// Existing Mitochondrion & Plastid (preserve + add category & cutawayOcclusion metadata)
$mito = $existingById['mitochondrion'];
$mito['category'] = 'cell';
$mito['unitLabel'] = 'cell parts';
$mito['cutawayOcclusion'] = true;
$mito['outerShellKey'] = 'Outer_membrane';

$plastid = $existingById['plastid'];
$plastid['category'] = 'cell';
$plastid['unitLabel'] = 'cell parts';
$plastid['cutawayOcclusion'] = true;
$plastid['outerShellKey'] = 'Outer_membrane';

// 2-7. Six real Z-Anatomy focused human organ exhibits
$heart = [
    'id' => 'human_heart',
    'name' => 'Human Heart',
    'category' => 'anatomy',
    'unitLabel' => 'organ layers',
    'subtitle' => 'Four chambers, valves, coronary vessels, and great vessels',
    'description' => 'Inspect the four pumping chambers, one-way heart valves, aorta, vena cava, and surface coronary vessels.',
    'render' => './assets/models/renders/human_heart.png',
    'outline' => 'body',
    'scaleNote' => '',
    'hasDepthSlider' => false,
    'singleGlb' => 'human_heart',
    'useAnatomyDb' => true,
    'cameraAngle' => [0.36, 0.24, 1.85],
    'tours' => [],
    'layers' => [
        ['slug' => 'chambers', 'name' => 'Chambers & muscle', 'colorToken' => '--sys-cardiovascular', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'valves', 'name' => 'Heart valves', 'colorToken' => '--sys-skeleton', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'great_vessels', 'name' => 'Great vessels', 'colorToken' => '--sys-muscles', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'coronary_vessels', 'name' => 'Coronary vessels', 'colorToken' => '--sys-digestive', 'defaultOn' => true, 'mode' => 'group'],
    ],
    'meshGroups' => groupMeshes($manifest, 'human_heart'),
    'parts' => [],
];

$brain = [
    'id' => 'human_brain',
    'name' => 'Human Brain',
    'category' => 'anatomy',
    'unitLabel' => 'organ layers',
    'subtitle' => 'Cerebral cortex, cerebellum, brainstem, and inner ventricles',
    'description' => 'Explore the folded cerebral hemispheres, cerebellum, brainstem, deep nuclei, and fluid-filled ventricles.',
    'render' => './assets/models/renders/human_brain.png',
    'outline' => 'body',
    'scaleNote' => '',
    'hasDepthSlider' => false,
    'singleGlb' => 'human_brain',
    'useAnatomyDb' => true,
    'cameraAngle' => [0.95, 0.36, 1.70],
    'tours' => [],
    'layers' => [
        ['slug' => 'cerebrum', 'name' => 'Cerebrum', 'colorToken' => '--sys-nervous', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'cerebellum', 'name' => 'Cerebellum', 'colorToken' => '--sys-muscles', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'brainstem', 'name' => 'Brainstem', 'colorToken' => '--sys-skin', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'deep_structures', 'name' => 'Deep brain', 'colorToken' => '--sys-digestive', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'ventricles', 'name' => 'Ventricles', 'colorToken' => '--sys-respiratory', 'defaultOn' => true, 'mode' => 'group'],
    ],
    'meshGroups' => groupMeshes($manifest, 'human_brain'),
    'parts' => [],
];

$skull = [
    'id' => 'human_skull',
    'name' => 'Human Skull',
    'category' => 'anatomy',
    'unitLabel' => 'bone groups',
    'subtitle' => 'Cranial vault, facial bones, jaw, and individual teeth',
    'description' => 'Examine every interlocked bone protecting the brain, eye sockets, nose, jaw, and full set of teeth.',
    'render' => './assets/models/renders/human_skull.png',
    'outline' => 'body',
    'scaleNote' => '',
    'hasDepthSlider' => false,
    'singleGlb' => 'human_skull',
    'useAnatomyDb' => true,
    'cameraAngle' => [0.58, 0.22, 1.85],
    'tours' => [],
    'layers' => [
        ['slug' => 'neurocranium', 'name' => 'Braincase bones', 'colorToken' => '--sys-skeleton', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'facial_bones', 'name' => 'Facial bones', 'colorToken' => '--sys-skin', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'mandible', 'name' => 'Lower jaw & hyoid', 'colorToken' => '--sys-digestive', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'teeth', 'name' => 'Teeth', 'colorToken' => '--sys-respiratory', 'defaultOn' => true, 'mode' => 'group'],
    ],
    'meshGroups' => groupMeshes($manifest, 'human_skull'),
    'parts' => [],
];

$eye = [
    'id' => 'human_eye',
    'name' => 'Human Eye',
    'category' => 'anatomy',
    'unitLabel' => 'organ layers',
    'subtitle' => 'Cornea, iris, lens, retina, optic nerve, and eye muscles',
    'description' => 'Look through the clear cornea to inspect the iris, lens, optic nerve, and six muscles that steer your gaze.',
    'render' => './assets/models/renders/human_eye.png',
    'outline' => 'body',
    'scaleNote' => '',
    'hasDepthSlider' => false,
    'singleGlb' => 'human_eye',
    'useAnatomyDb' => true,
    'cameraAngle' => [0.85, 0.30, 1.75],
    'tours' => [],
    'layers' => [
        ['slug' => 'outer_coat', 'name' => 'Cornea & sclera', 'colorToken' => '--sys-respiratory', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'iris_lens', 'name' => 'Iris & lens', 'colorToken' => '--sys-thylakoid', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'retina_vitreous', 'name' => 'Retina & vitreous', 'colorToken' => '--sys-digestive', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'optic_nerve', 'name' => 'Optic nerve', 'colorToken' => '--sys-nervous', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'eye_muscles', 'name' => 'Eye muscles & gland', 'colorToken' => '--sys-muscles', 'defaultOn' => true, 'mode' => 'group'],
    ],
    'meshGroups' => groupMeshes($manifest, 'human_eye'),
    'parts' => [],
];

$ear = [
    'id' => 'human_ear',
    'name' => 'Human Ear',
    'category' => 'anatomy',
    'unitLabel' => 'organ layers',
    'subtitle' => 'Eardrum, three tiny hearing bones, cochlea, and balance labyrinth',
    'description' => 'Follow sound from the eardrum across the malleus, incus, and stapes into the spiral cochlea and balance canals.',
    'render' => './assets/models/renders/human_ear.png',
    'outline' => 'body',
    'scaleNote' => '',
    'hasDepthSlider' => false,
    'singleGlb' => 'human_ear',
    'useAnatomyDb' => true,
    'cameraAngle' => [0.42, 0.34, 1.85],
    'tours' => [],
    'layers' => [
        ['slug' => 'eardrum_tube', 'name' => 'Eardrum & tube', 'colorToken' => '--sys-digestive', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'ossicles', 'name' => 'Hearing bones', 'colorToken' => '--sys-skeleton', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'inner_ear', 'name' => 'Cochlea & nerves', 'colorToken' => '--sys-nervous', 'defaultOn' => true, 'mode' => 'group'],
    ],
    'meshGroups' => groupMeshes($manifest, 'human_ear'),
    'parts' => [],
];

$lungs = [
    'id' => 'human_lungs',
    'name' => 'Lungs & Trachea',
    'category' => 'anatomy',
    'unitLabel' => 'organ layers',
    'subtitle' => 'Voice box, windpipe, branching airways, and five lung lobes',
    'description' => 'See how air travels through the larynx, trachea, and branching bronchi into the right and left lung lobes.',
    'render' => './assets/models/renders/human_lungs.png',
    'outline' => 'body',
    'scaleNote' => '',
    'hasDepthSlider' => false,
    'singleGlb' => 'human_lungs',
    'useAnatomyDb' => true,
    'cameraAngle' => [0.28, 0.16, 1.90],
    'tours' => [],
    'layers' => [
        ['slug' => 'larynx', 'name' => 'Voice box (larynx)', 'colorToken' => '--sys-skeleton', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'trachea_bronchi', 'name' => 'Windpipe & airways', 'colorToken' => '--sys-respiratory', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'right_lung', 'name' => 'Right lung lobes', 'colorToken' => '--sys-muscles', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'left_lung', 'name' => 'Left lung lobes', 'colorToken' => '--sys-cardiovascular', 'defaultOn' => true, 'mode' => 'group'],
        ['slug' => 'pleura', 'name' => 'Pleural lining', 'colorToken' => '--sys-matrix', 'defaultOn' => false, 'mode' => 'group'],
    ],
    'meshGroups' => groupMeshes($manifest, 'human_lungs'),
    'parts' => [],
];

// 8. Animal Cell
$animalCellSrc = 'OpenStax Biology 2e (CC BY 4.0) & Alberts, Molecular Biology of the Cell';
$animalCell = [
    'id' => 'animal_cell',
    'name' => 'Animal Cell',
    'category' => 'cell',
    'unitLabel' => 'organelles',
    'subtitle' => 'A cutaway living animal cell showing all major organelles',
    'description' => 'Explore the nucleus, rough and smooth ER, Golgi body, mitochondria, lysosomes, and centrosome inside a cut-open cell.',
    'render' => './assets/models/renders/animal_cell.png',
    'outline' => 'cell',
    'scaleNote' => 'Illustrative model, not to scale',
    'hasDepthSlider' => false,
    'singleGlb' => 'animal_cell',
    'cutawayOcclusion' => true,
    'outerShellKey' => 'Plasma_membrane',
    'cameraAngle' => [0.56, 1.15, 2.35],
    'tours' => [],
    'layers' => [
        ['slug' => 'Plasma_membrane', 'name' => 'Plasma membrane', 'colorToken' => '--sys-skin', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Cytoplasm', 'name' => 'Cytoplasm', 'colorToken' => '--sys-matrix', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Nucleus', 'name' => 'Nucleus', 'colorToken' => '--sys-genetic', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Nucleolus', 'name' => 'Nucleolus', 'colorToken' => '--sys-genetic', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Rough_ER', 'name' => 'Rough ER', 'colorToken' => '--sys-respiratory', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Smooth_ER', 'name' => 'Smooth ER', 'colorToken' => '--sys-respiratory', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Golgi_apparatus', 'name' => 'Golgi apparatus', 'colorToken' => '--sys-digestive', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Mitochondria', 'name' => 'Mitochondria', 'colorToken' => '--sys-membrane', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Lysosomes', 'name' => 'Lysosomes', 'colorToken' => '--sys-thylakoid', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Centrosome', 'name' => 'Centrosome', 'colorToken' => '--sys-nervous', 'defaultOn' => true, 'mode' => 'mesh'],
    ],
    'parts' => [
        'Plasma_membrane' => p('Plasma membrane', 'Animal Cell', 'Flexible outer boundary wrapping all the way around the cell.', 'Protects the cell and controls what water, nutrients, signals, and waste enter or leave.', 'Cytoplasm, Golgi apparatus', $animalCellSrc),
        'Cytoplasm' => p('Cytoplasm', 'Animal Cell', 'Soft gel-like fluid filling the space inside the plasma membrane.', 'Holds all the cell organelles in place and supports thousands of chemical reactions.', 'Plasma membrane, Mitochondria, Lysosomes', $animalCellSrc),
        'Nucleus' => p('Nucleus', 'Animal Cell', 'Large rounded control chamber near the center of the cell.', 'Stores the cell\'s DNA safely inside a double wall and directs which proteins the cell makes.', 'Nucleolus, Rough ER', $animalCellSrc),
        'Nucleolus' => p('Nucleolus', 'Animal Cell', 'Dense dark round core sitting inside the nucleus.', 'Builds the subunits of ribosomes, the tiny protein factories sent out into the cytoplasm.', 'Nucleus, Rough ER', $animalCellSrc),
        'Rough_ER' => p('Rough endoplasmic reticulum', 'Animal Cell', 'Folded membrane sheets studded with tiny ribosomes right next to the nucleus.', 'Helps fold, modify, and transport newly made proteins headed for membranes or export.', 'Nucleus, Smooth ER, Golgi apparatus', $animalCellSrc),
        'Smooth_ER' => p('Smooth endoplasmic reticulum', 'Animal Cell', 'Branching network of smooth tubes extending outward from the rough ER.', 'Makes lipids and membrane fats, stores calcium, and helps break down harmful chemicals.', 'Rough ER, Cytoplasm', $animalCellSrc),
        'Golgi_apparatus' => p('Golgi apparatus', 'Animal Cell', 'Stack of curved flattened pouches with small budding sacs near the cell edge.', 'Sorts, tags, and packages proteins and fats from the ER and ships them to their destinations.', 'Rough ER, Plasma membrane, Lysosomes', $animalCellSrc),
        'Mitochondria' => p('Mitochondria', 'Animal Cell', 'Bean-shaped energy organelles scattered through the cytoplasm.', 'Convert fuel from food and oxygen into ATP, the energy currency that powers cell work.', 'Cytoplasm, Rough ER', $animalCellSrc),
        'Lysosomes' => p('Lysosomes', 'Animal Cell', 'Small round sacs filled with digestive enzymes floating in the cytoplasm.', 'Recycle worn-out cell parts and break down captured debris or invading microbes.', 'Golgi apparatus, Cytoplasm', $animalCellSrc),
        'Centrosome' => p('Centrosome (centrioles)', 'Animal Cell', 'Pair of tiny barrel-shaped microtubule bundles resting beside the nucleus.', 'Organizes the cell\'s internal tracks and helps pull chromosomes apart evenly when the cell divides.', 'Nucleus, Cytoplasm', $animalCellSrc),
    ],
];

// 9. Plant Cell
$plantCellSrc = 'OpenStax Biology 2e (CC BY 4.0) & Cooper, The Cell (NCBI Bookshelf)';
$plantCell = [
    'id' => 'plant_cell',
    'name' => 'Plant Cell',
    'category' => 'cell',
    'unitLabel' => 'organelles',
    'subtitle' => 'Rigid cell wall, large water vacuole, and green chloroplasts',
    'description' => 'Look inside a plant cell to see its sturdy cellulose wall, giant central vacuole, chloroplasts, and nucleus.',
    'render' => './assets/models/renders/plant_cell.png',
    'outline' => 'cell',
    'scaleNote' => 'Illustrative model, not to scale',
    'hasDepthSlider' => false,
    'singleGlb' => 'plant_cell',
    'cutawayOcclusion' => true,
    'outerShellKey' => 'Cell_wall',
    'cameraAngle' => [0.58, 1.12, 2.38],
    'tours' => [],
    'layers' => [
        ['slug' => 'Cell_wall', 'name' => 'Cell wall', 'colorToken' => '--sys-thylakoid', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Plasma_membrane', 'name' => 'Plasma membrane', 'colorToken' => '--sys-lymphatic', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Central_vacuole', 'name' => 'Central vacuole', 'colorToken' => '--sys-respiratory', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Nucleus', 'name' => 'Nucleus', 'colorToken' => '--sys-genetic', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Chloroplasts', 'name' => 'Chloroplasts', 'colorToken' => '--sys-thylakoid', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Endoplasmic_reticulum', 'name' => 'Endoplasmic reticulum', 'colorToken' => '--sys-respiratory', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Golgi_apparatus', 'name' => 'Golgi apparatus', 'colorToken' => '--sys-digestive', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Mitochondria', 'name' => 'Mitochondria', 'colorToken' => '--sys-membrane', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Cytoplasm', 'name' => 'Cytoplasm', 'colorToken' => '--sys-matrix', 'defaultOn' => true, 'mode' => 'mesh'],
    ],
    'parts' => [
        'Cell_wall' => p('Cell wall', 'Plant Cell', 'Thick protective outer layer giving the plant cell its hexagonal shape.', 'Made of strong cellulose fibers that support the plant upright and prevent the cell from bursting.', 'Plasma membrane, Chloroplasts', $plantCellSrc),
        'Plasma_membrane' => p('Plasma membrane', 'Plant Cell', 'Thin flexible living lining pressed snugly inside the cell wall.', 'Controls which water, minerals, and sugars move into and out of the plant cell.', 'Cell wall, Cytoplasm', $plantCellSrc),
        'Central_vacuole' => p('Central vacuole', 'Plant Cell', 'Large clear water-filled sac taking up much of the inner room.', 'Stores water, nutrients, and salts, pushing gently outward so stems and leaves stay firm and crisp.', 'Cytoplasm, Nucleus, Chloroplasts', $plantCellSrc),
        'Nucleus' => p('Nucleus', 'Plant Cell', 'Rounded DNA chamber pushed toward the side by the large central vacuole.', 'Holds the plant\'s genetic instructions and coordinates growth, repair, and protein production.', 'Endoplasmic reticulum, Central vacuole', $plantCellSrc),
        'Chloroplasts' => p('Chloroplasts', 'Plant Cell', 'Green lens-shaped organelles arranged around the outer rim of the cell.', 'Capture sunlight with chlorophyll to turn carbon dioxide and water into sugar and oxygen.', 'Cytoplasm, Mitochondria, Central vacuole', $plantCellSrc),
        'Endoplasmic_reticulum' => p('Endoplasmic reticulum', 'Plant Cell', 'Folded membrane sheets wrapped closely around the nucleus.', 'Builds and folds new proteins and lipids needed across the plant cell.', 'Nucleus, Golgi apparatus', $plantCellSrc),
        'Golgi_apparatus' => p('Golgi apparatus', 'Plant Cell', 'Stacked curved pouches near the center-front of the cytoplasm.', 'Packages proteins and builds carbohydrate materials used to grow the plant cell wall.', 'Endoplasmic reticulum, Plasma membrane', $plantCellSrc),
        'Mitochondria' => p('Mitochondria', 'Plant Cell', 'Bean-shaped energy organelles resting in the cytoplasm.', 'Break down sugars made during photosynthesis into ATP energy day and night.', 'Chloroplasts, Cytoplasm', $plantCellSrc),
        'Cytoplasm' => p('Cytoplasm', 'Plant Cell', 'Thin gel layer flowing between the plasma membrane and the central vacuole.', 'Carries nutrients and moves chloroplasts around the cell to catch the best light.', 'Plasma membrane, Central vacuole', $plantCellSrc),
    ],
];

// 10. Neuron
$neuronSrc = 'OpenStax Anatomy and Physiology 2e (CC BY 4.0)';
$neuron = [
    'id' => 'neuron',
    'name' => 'Neuron (Nerve Cell)',
    'category' => 'cell',
    'unitLabel' => 'cell parts',
    'subtitle' => 'Dendrites, cell body, myelin-wrapped axon, and synaptic tips',
    'description' => 'Trace how electrical nerve signals enter the dendrites, race along the myelinated axon, and pass to the next cell.',
    'render' => './assets/models/renders/neuron.png',
    'outline' => 'cell',
    'scaleNote' => 'Illustrative model, not to scale',
    'hasDepthSlider' => false,
    'singleGlb' => 'neuron',
    'cutawayOcclusion' => false,
    'cameraAngle' => [0.16, 0.72, 2.55],
    'tours' => [],
    'layers' => [
        ['slug' => 'Cell_body', 'name' => 'Cell body (soma)', 'colorToken' => '--sys-respiratory', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Nucleus', 'name' => 'Nucleus', 'colorToken' => '--sys-genetic', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Dendrites', 'name' => 'Dendrites', 'colorToken' => '--sys-respiratory', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Axon', 'name' => 'Axon', 'colorToken' => '--sys-nervous', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Myelin_sheath', 'name' => 'Myelin sheath', 'colorToken' => '--sys-skeleton', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Nodes_of_Ranvier', 'name' => 'Nodes of Ranvier', 'colorToken' => '--sys-digestive', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Axon_terminals', 'name' => 'Axon terminals', 'colorToken' => '--sys-thylakoid', 'defaultOn' => true, 'mode' => 'mesh'],
    ],
    'parts' => [
        'Cell_body' => p('Cell body (soma)', 'Neuron', 'Star-shaped main hub at the left side where the branches meet.', 'Combines incoming messages from the dendrites and keeps the nerve cell healthy and supplied with proteins.', 'Nucleus, Dendrites, Axon', $neuronSrc),
        'Nucleus' => p('Nucleus', 'Neuron', 'Round control center tucked inside the cut-open cell body.', 'Holds the neuron\'s DNA instructions for making signaling channels and neurotransmitters.', 'Cell body', $neuronSrc),
        'Dendrites' => p('Dendrites', 'Neuron', 'Tree-like branching fibers spreading outward from the cell body.', 'Act like receiving antennas that pick up chemical signals from neighboring nerve cells.', 'Cell body, Axon terminals', $neuronSrc),
        'Axon' => p('Axon', 'Neuron', 'Long slender cable extending from the cell body all the way to the terminals.', 'Carries fast electrical impulses (action potentials) away from the cell body toward target cells.', 'Cell body, Myelin sheath, Nodes of Ranvier', $neuronSrc),
        'Myelin_sheath' => p('Myelin sheath', 'Neuron', 'Glossy fatty insulating sleeves wrapped along sections of the axon.', 'Insulates the axon like plastic around a wire so nerve signals travel much faster.', 'Axon, Nodes of Ranvier', $neuronSrc),
        'Nodes_of_Ranvier' => p('Nodes of Ranvier', 'Neuron', 'Tiny bare gaps between neighboring myelin sleeves along the axon.', 'Packed with ion channels that recharge the electrical impulse so it leaps rapidly from node to node.', 'Myelin sheath, Axon', $neuronSrc),
        'Axon_terminals' => p('Axon terminals', 'Neuron', 'Branching tips ending in rounded knobs at the far right end of the axon.', 'Release chemical messengers (neurotransmitters) across the synapse to talk to the next nerve or muscle.', 'Axon, Dendrites', $neuronSrc),
    ],
];

// 11. Cell Nucleus
$nucSrc = 'Alberts et al., Molecular Biology of the Cell (NCBI Bookshelf)';
$cellNucleus = [
    'id' => 'cell_nucleus',
    'name' => 'Cell Nucleus',
    'category' => 'cell',
    'unitLabel' => 'structures',
    'subtitle' => 'Double nuclear membrane, octagonal pores, chromatin, and nucleolus',
    'description' => 'Zoom into the cell\'s genetic vault to inspect its double envelope, protein pore gates, DNA chromatin, and nucleolus.',
    'render' => './assets/models/renders/cell_nucleus.png',
    'outline' => 'cell',
    'scaleNote' => 'Illustrative model, not to scale',
    'hasDepthSlider' => false,
    'singleGlb' => 'cell_nucleus',
    'cutawayOcclusion' => true,
    'outerShellKey' => 'Outer_nuclear_membrane',
    'cameraAngle' => [0.65, 1.05, 2.25],
    'tours' => [],
    'layers' => [
        ['slug' => 'Outer_nuclear_membrane', 'name' => 'Outer membrane', 'colorToken' => '--sys-genetic', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Inner_nuclear_membrane', 'name' => 'Inner membrane', 'colorToken' => '--sys-genetic', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Nuclear_pores', 'name' => 'Nuclear pores', 'colorToken' => '--sys-digestive', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Nucleoplasm', 'name' => 'Nucleoplasm', 'colorToken' => '--sys-matrix', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Chromatin', 'name' => 'Chromatin', 'colorToken' => '--sys-respiratory', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Nucleolus', 'name' => 'Nucleolus', 'colorToken' => '--sys-cardiovascular', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Rough_ER_collar', 'name' => 'Rough ER collar', 'colorToken' => '--sys-respiratory', 'defaultOn' => true, 'mode' => 'mesh'],
    ],
    'parts' => [
        'Outer_nuclear_membrane' => p('Outer nuclear membrane', 'Cell Nucleus', 'Outer skin of the double nuclear envelope.', 'Protects the genome and connects directly to the rough endoplasmic reticulum outside.', 'Inner nuclear membrane, Nuclear pores, Rough ER collar', $nucSrc),
        'Inner_nuclear_membrane' => p('Inner nuclear membrane', 'Cell Nucleus', 'Second smooth membrane layer just inside the outer envelope.', 'Lines the inside of the nucleus and anchors structural support fibers that hold chromatin in place.', 'Outer nuclear membrane, Nucleoplasm, Chromatin', $nucSrc),
        'Nuclear_pores' => p('Nuclear pore complexes', 'Cell Nucleus', 'Eight-sided protein rosette rings dotting the entire nuclear envelope.', 'Act as selective security gates letting RNA and ribosome parts out while importing needed proteins.', 'Outer nuclear membrane, Inner nuclear membrane', $nucSrc),
        'Nucleoplasm' => p('Nucleoplasm', 'Cell Nucleus', 'Clear gel-like fluid filling the inside of the nucleus.', 'Cushions the DNA strands and carries building blocks needed to copy genes into RNA.', 'Chromatin, Nucleolus', $nucSrc),
        'Chromatin' => p('Chromatin', 'Cell Nucleus', 'Long coiled loops of DNA wrapped around histone proteins filling the nucleus.', 'Packs meters of genetic code neatly inside the tiny nucleus while keeping active genes easy to read.', 'Nucleolus, Nucleoplasm, Inner nuclear membrane', $nucSrc),
        'Nucleolus' => p('Nucleolus', 'Cell Nucleus', 'Dense rounded core resting inside the cut-open nucleus.', 'Reads ribosomal genes and assembles ribosome building blocks before sending them through nuclear pores.', 'Chromatin, Nuclear pores', $nucSrc),
        'Rough_ER_collar' => p('Rough ER collar', 'Cell Nucleus', 'Ribosome-studded membrane folds attached directly to the outside of the nucleus.', 'Receives messenger RNA leaving the nuclear pores so ribosomes can immediately build new proteins.', 'Outer nuclear membrane, Nuclear pores', $nucSrc),
    ],
];

// 12. DNA Double Helix
$dnaSrc = 'OpenStax Biology 2e (CC BY 4.0) & Alberts, Molecular Biology of the Cell';
$dnaHelix = [
    'id' => 'dna_helix',
    'name' => 'DNA Double Helix',
    'category' => 'molecular',
    'unitLabel' => 'components',
    'subtitle' => 'Sugar-phosphate strands, A-T & G-C bases, and hydrogen bonds',
    'description' => 'Rotate a right-handed B-DNA helix showing the major and minor grooves, four bases, and paired hydrogen bonds.',
    'render' => './assets/models/renders/dna_helix.png',
    'outline' => 'cell',
    'scaleNote' => 'Illustrative model, not to scale',
    'hasDepthSlider' => false,
    'singleGlb' => 'dna_helix',
    'cutawayOcclusion' => false,
    'cameraAngle' => [0.55, 0.35, 2.35],
    'tours' => [],
    'layers' => [
        ['slug' => 'Phosphate_backbone', 'name' => 'Phosphate backbone', 'colorToken' => '--sys-digestive', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Deoxyribose_sugar', 'name' => 'Deoxyribose sugar', 'colorToken' => '--sys-respiratory', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Adenine', 'name' => 'Adenine (A)', 'colorToken' => '--sys-cardiovascular', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Thymine', 'name' => 'Thymine (T)', 'colorToken' => '--sys-nervous', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Guanine', 'name' => 'Guanine (G)', 'colorToken' => '--sys-thylakoid', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Cytosine', 'name' => 'Cytosine (C)', 'colorToken' => '--sys-genetic', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Hydrogen_bonds', 'name' => 'Hydrogen bonds', 'colorToken' => '--sys-matrix', 'defaultOn' => true, 'mode' => 'mesh'],
    ],
    'parts' => [
        'Phosphate_backbone' => p('Phosphate backbone', 'DNA Double Helix', 'Two twisting outer rails running in opposite directions along the helix.', 'Links one sugar unit to the next with strong chemical bonds that protect the inner genetic code.', 'Deoxyribose sugar', $dnaSrc),
        'Deoxyribose_sugar' => p('Deoxyribose sugar', 'DNA Double Helix', 'Five-carbon sugar rings sitting just inside each phosphate rail.', 'Connects the outer phosphate backbone to each inner nitrogen base letter (A, T, G, or C).', 'Phosphate backbone, Adenine, Thymine, Guanine, Cytosine', $dnaSrc),
        'Adenine' => p('Adenine (A)', 'DNA Double Helix', 'Double-ring purine base (coral red) jutting inward from the sugar ring.', 'Always pairs across the helix with Thymine using two hydrogen bonds to spell genetic instructions.', 'Thymine, Hydrogen bonds, Deoxyribose sugar', $dnaSrc),
        'Thymine' => p('Thymine (T)', 'DNA Double Helix', 'Single-ring pyrimidine base (golden amber) paired opposite Adenine.', 'Locks strictly with Adenine via two hydrogen bonds so DNA copies accurately during cell division.', 'Adenine, Hydrogen bonds, Deoxyribose sugar', $dnaSrc),
        'Guanine' => p('Guanine (G)', 'DNA Double Helix', 'Double-ring purine base (emerald green) projecting inward across the helix.', 'Always pairs with Cytosine using three strong hydrogen bonds, adding extra stability to the DNA twist.', 'Cytosine, Hydrogen bonds, Deoxyribose sugar', $dnaSrc),
        'Cytosine' => p('Cytosine (C)', 'DNA Double Helix', 'Single-ring pyrimidine base (sapphire blue) paired opposite Guanine.', 'Forms three hydrogen bonds strictly with Guanine to keep the two DNA strands the exact same width.', 'Guanine, Hydrogen bonds, Deoxyribose sugar', $dnaSrc),
        'Hydrogen_bonds' => p('Hydrogen bonds', 'DNA Double Helix', 'Delicate cross-bridges linking matched bases down the center of the helix.', 'Hold the two strands together (2 bonds for A-T, 3 for G-C) yet unzip easily when cells copy DNA.', 'Adenine, Thymine, Guanine, Cytosine', $dnaSrc),
    ],
];

// 13. Bacteriophage T4
$phageSrc = 'OpenStax Microbiology (CC BY 4.0)';
$phage = [
    'id' => 'bacteriophage',
    'name' => 'Bacteriophage (T4)',
    'category' => 'molecular',
    'unitLabel' => 'viral parts',
    'subtitle' => 'A bacteria-infecting virus with cutaway head and landing legs',
    'description' => 'Inspect a T4 phage\'s faceted capsid, tightly coiled DNA, contractile tail sheath, baseplate, and jointed tail fibers.',
    'render' => './assets/models/renders/bacteriophage.png',
    'outline' => 'cell',
    'scaleNote' => 'Illustrative model, not to scale',
    'hasDepthSlider' => false,
    'singleGlb' => 'bacteriophage',
    'cutawayOcclusion' => false,
    'cameraAngle' => [0.62, 0.45, 2.55],
    'tours' => [],
    'layers' => [
        ['slug' => 'Capsid_head', 'name' => 'Capsid head', 'colorToken' => '--sys-respiratory', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Viral_DNA', 'name' => 'Viral DNA', 'colorToken' => '--sys-cardiovascular', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Collar_and_whiskers', 'name' => 'Collar & whiskers', 'colorToken' => '--sys-digestive', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Tail_sheath', 'name' => 'Tail sheath', 'colorToken' => '--sys-genetic', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Inner_tail_tube', 'name' => 'Inner tail tube', 'colorToken' => '--sys-skeleton', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Baseplate', 'name' => 'Baseplate & pins', 'colorToken' => '--sys-membrane', 'defaultOn' => true, 'mode' => 'mesh'],
        ['slug' => 'Tail_fibers', 'name' => 'Tail fibers', 'colorToken' => '--sys-muscles', 'defaultOn' => true, 'mode' => 'mesh'],
    ],
    'parts' => [
        'Capsid_head' => p('Capsid head', 'Bacteriophage T4', 'Elongated geometric protein shell at the top of the virus (cut open in front).', 'Forms a tough protective armored vault around the virus\'s tightly packed DNA genome.', 'Viral DNA, Collar and whiskers', $phageSrc),
        'Viral_DNA' => p('Viral DNA', 'Bacteriophage T4', 'Tightly wound double-stranded genetic coil packed inside the capsid head.', 'Carries the blueprint injected into a host bacterium to reprogram it into building new phages.', 'Capsid head, Inner tail tube', $phageSrc),
        'Collar_and_whiskers' => p('Collar and whiskers', 'Bacteriophage T4', 'Six-sided neck ring and fine sensing threads between the head and tail.', 'Joins the capsid head to the tail and helps fold the long tail fibers when conditions are poor for landing.', 'Capsid head, Tail sheath', $phageSrc),
        'Tail_sheath' => p('Contractile tail sheath', 'Bacteriophage T4', 'Helically ribbed outer sleeve surrounding the central tail tube.', 'Acts like a spring-loaded piston that contracts rapidly on landing to drive the inner needle through the bacterial wall.', 'Inner tail tube, Collar and whiskers, Baseplate', $phageSrc),
        'Inner_tail_tube' => p('Inner tail tube', 'Bacteriophage T4', 'Hollow rigid protein cylinder running straight down the middle of the sheath.', 'Serves as a microscopic syringe channel delivering viral DNA from the head into the bacterium.', 'Tail sheath, Viral DNA, Baseplate', $phageSrc),
        'Baseplate' => p('Baseplate and tail pins', 'Bacteriophage T4', 'Six-sided docking hub at the bottom of the tail armed with short spikes.', 'Locks onto the bacterial surface and triggers sheath contraction while piercing the outer cell layer.', 'Tail fibers, Tail sheath, Inner tail tube', $phageSrc),
        'Tail_fibers' => p('Long tail fibers', 'Bacteriophage T4', 'Six long jointed leg-like proteins radiating outward from the baseplate.', 'Walk across a bacterium\'s surface like sensors to recognize the right host receptors before locking down.', 'Baseplate', $phageSrc),
    ],
];

// Curated 15-Exhibit Atlas Order (Human Anatomy -> Cells & Organelles -> DNA & Viruses)
$out = [
    'models' => [
        $humanBody,
        $heart,
        $brain,
        $skull,
        $eye,
        $ear,
        $lungs,
        $animalCell,
        $plantCell,
        $neuron,
        $cellNucleus,
        $mito,
        $plastid,
        $dnaHelix,
        $phage,
    ],
];

file_put_contents("$root/models.json", json_encode($out, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n");
echo "WROTE models.json with " . count($out['models']) . " exhibits!\n";
foreach ($out['models'] as $m) {
    $mc = 0;
    if (!empty($m['meshGroups'])) {
        foreach ($m['meshGroups'] as $arr) $mc += count($arr);
    }
    echo sprintf("  - %-15s | cat=%-9s | layers=%2d | groupedMeshes=%3d | parts=%2d\n",
        $m['id'], $m['category'], count($m['layers']), $mc, count($m['parts'] ?? [])
    );
}
