/**
 * The dictionaries, one file per screen group and language (Russian version design
 * 2026-12-03, §1). English is the source: its shape types every key.
 */
import enApp from './en/app.json'
import enCommon from './en/common.json'
import enGraph from './en/graph.json'
import enGuide from './en/guide.json'
import enLesson from './en/lesson.json'
import enLibrary from './en/library.json'
import enPapers from './en/papers.json'
import enMainApp from './en/main-app.json'
import enMainBrief from './en/main-brief.json'
import enMainData from './en/main-data.json'
import enMainEngine from './en/main-engine.json'
import enPersonas from './en/personas.json'
import enSettings from './en/settings.json'
import enHome from './en/home.json'
import enSetup from './en/setup.json'
import ruApp from './ru/app.json'
import ruCommon from './ru/common.json'
import ruGraph from './ru/graph.json'
import ruGuide from './ru/guide.json'
import ruLesson from './ru/lesson.json'
import ruLibrary from './ru/library.json'
import ruPapers from './ru/papers.json'
import ruMainApp from './ru/main-app.json'
import ruMainBrief from './ru/main-brief.json'
import ruMainData from './ru/main-data.json'
import ruMainEngine from './ru/main-engine.json'
import ruPersonas from './ru/personas.json'
import ruSettings from './ru/settings.json'
import ruHome from './ru/home.json'
import ruSetup from './ru/setup.json'

export const en = {
  common: enCommon,
  app: enApp,
  lesson: enLesson,
  graph: enGraph,
  guide: enGuide,
  papers: enPapers,
  library: enLibrary,
  personas: enPersonas,
  settings: enSettings,
  home: enHome,
  setup: enSetup,
  main: { app: enMainApp, brief: enMainBrief, data: enMainData, engine: enMainEngine }
}

export const ru = {
  common: ruCommon,
  app: ruApp,
  lesson: ruLesson,
  graph: ruGraph,
  guide: ruGuide,
  papers: ruPapers,
  library: ruLibrary,
  personas: ruPersonas,
  settings: ruSettings,
  home: ruHome,
  setup: ruSetup,
  main: { app: ruMainApp, brief: ruMainBrief, data: ruMainData, engine: ruMainEngine }
}
