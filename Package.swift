// swift-tools-version: 6.0

import Foundation
import PackageDescription

let package = Package(
  name: "SbaiahmedModal",
  platforms: [.iOS("15.1")],
  products: [
    .library(name: "SbaiahmedModal", targets: ["SbaiahmedModal"]),
  ],
  dependencies: [
    .package(name: "ReactNative", path: "../../../../xcframeworks"),
    .package(name: "React-GeneratedCode", path: "../../../ios"),
  ],
  targets: [
    .target(
      name: "SbaiahmedModal",
      dependencies: [
        .product(name: "ReactHeaders", package: "ReactNative"),
        .product(name: "ReactNativeHeaders", package: "ReactNative"),
        .product(name: "ReactNativeDependenciesHeaders", package: "ReactNative"),
        .product(name: "ReactAppHeaders", package: "React-GeneratedCode"),
      ],
      path: ".",
      exclude: ["example", "node_modules"].filter {
        FileManager.default.fileExists(atPath: "\(Context.packageDirectory)/\($0)")
      },
      sources: ["ios", "cpp"],
      publicHeadersPath: "ios/include",
      cxxSettings: [
        .headerSearchPath("cpp"),
        .define("DEBUG", .when(configuration: .debug)),
        .define("NDEBUG", .when(configuration: .release)),
      ]
    ),
  ],
  cxxLanguageStandard: .cxx20
)
