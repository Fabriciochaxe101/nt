export type Product = {
  slug: string
  name: string
  shortName: string
  price: number
  category: string
  description: string
  details: string[]
  image: string
  previewVideo?: string
  icon: 'video' | 'photo' | 'home' | 'letter' | 'certificate' | 'gift'
  badge?: string
  needsPhoto?: boolean
}

export const products: Product[] = [
  {
    slug: 'video-papai-noel',
    name: 'Vídeo personalizado do Papai Noel',
    shortName: 'Vídeo do Papai Noel',
    price: 24.9,
    category: 'Vídeo',
    description: 'Uma mensagem especial, com o nome e as histórias que fazem seu pequeno brilhar.',
    details: ['Mensagem personalizada com nome e conquistas', 'Roteiro criado para esta experiência', 'Entrega digital após produção'],
    image: '/images/santa-lendo-livro-card.jpg',
    previewVideo: '/videos/santa-lendo-livro-web.mp4',
    icon: 'video',
    badge: 'Mais escolhido',
  },
  {
    slug: 'foto-com-papai-noel',
    name: 'Foto personalizada com o Papai Noel',
    shortName: 'Foto com o Papai Noel',
    price: 9.9,
    category: 'Foto',
    description: 'Uma lembrança de Natal feita para guardar — com cenário e detalhes personalizados.',
    details: ['Composição natalina personalizada', 'Arquivo digital em alta resolução', 'Foto selecionada pelo responsável'],
    image: '/images/papai-noel-oficina-card.jpg',
    icon: 'photo',
    needsPhoto: true,
  },
  {
    slug: 'papai-noel-em-casa',
    name: 'Papai Noel flagrado dentro de casa',
    shortName: 'Papai Noel em casa',
    price: 9.9,
    category: 'Foto',
    description: 'A magia de uma visita inesperada, preparada com o cenário da sua casa.',
    details: ['Cena personalizada para o ambiente', 'Arquivo digital para compartilhar', 'Foto do ambiente selecionada pelo responsável'],
    image: '/images/papai-noel-casa-card.jpg',
    icon: 'home',
    needsPhoto: true,
  },
  {
    slug: 'video-papai-noel-em-casa',
    name: 'Vídeo do Papai Noel dentro de casa',
    shortName: 'Vídeo em casa',
    price: 19.9,
    category: 'Vídeo',
    description: 'Uma visita em vídeo, pensada para o cantinho especial da sua família.',
    details: ['Roteiro com nome e detalhes da criança', 'Cenário inspirado na foto selecionada', 'Entrega digital após produção'],
    image: '/images/papai-noel-casa-card.jpg',
    previewVideo: '/videos/papai-noel-colocando-presente-web.mp4',
    icon: 'video',
    needsPhoto: true,
  },
  {
    slug: 'carta-do-papai-noel',
    name: 'Carta personalizada em PDF',
    shortName: 'Carta do Papai Noel',
    price: 7.9,
    category: 'Imprimível',
    description: 'Uma carta com palavras carinhosas, pronta para imprimir e colocar junto ao presente.',
    details: ['Texto personalizado com nome e conquistas', 'Arquivo PDF para impressão', 'Visual natalino para guardar'],
    image: '/images/christmas-greenery.jpg',
    icon: 'letter',
  },
  {
    slug: 'certificado-de-bom-comportamento',
    name: 'Certificado personalizado',
    shortName: 'Certificado especial',
    price: 4.9,
    category: 'Imprimível',
    description: 'Um certificado delicado para celebrar o esforço e as pequenas grandes conquistas.',
    details: ['Nome personalizado', 'Arquivo PDF para impressão', 'Mensagem positiva e acolhedora'],
    image: '/images/red-ornaments.jpg',
    icon: 'certificate',
  },
  {
    slug: 'combo-natal-magico',
    name: 'Combo Natal Mágico',
    shortName: 'Combo Natal Mágico',
    price: 39.9,
    category: 'Combo',
    description: 'Vídeo, carta e certificado em uma experiência completa para viver o Natal por mais tempo.',
    details: ['Vídeo personalizado do Papai Noel', 'Carta natalina em PDF', 'Certificado especial para imprimir'],
    image: '/images/wrapped-gift.jpg',
    icon: 'gift',
    badge: 'Experiência completa',
  },
]

export const formatPrice = (price: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(price)
